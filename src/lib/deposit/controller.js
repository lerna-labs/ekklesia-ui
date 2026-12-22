import { listWallets } from '../wallet/discover.js';
import { connectWallet, WalletNotFoundError, WrongNetworkError } from '../wallet/connect.js';
import { APIErrorCode, TxSignErrorCode, normalizeWalletError } from '../wallet/errors.js';
import { includesRewardAddress, rewardAddressHex } from '../wallet/address.js';
import { readUtxoRef } from '../wallet/utxo.js';
import { isTxHash, readLovelace } from './format.js';

/** Intent states in which a deposit transaction exists or may still land. */
export const LIVE_INTENT_STATES = Object.freeze([
  'prepared',
  'submitting',
  'submitted',
  'on_chain',
]);

/** Live intent states after the backend has signed. */
export const SIGNED_INTENT_STATES = Object.freeze(['submitting', 'submitted', 'on_chain']);

/** The most UTxO references sent to `prepare`. */
export const MAX_UTXO_REFS = 200;

/**
 * Time after the validity end before a signed intent can expire: 300 seconds past the validity
 * end, confirmed on a second pass at least 60 seconds later.
 */
export const RETRY_MARGIN_MS = 360_000;

/** Refusal codes the controller reads from `data.code` of a failed response. */
export const REFUSAL_CODES = Object.freeze({
  DEPOSIT_UNAVAILABLE: 'DEPOSIT_UNAVAILABLE',
  INSTANCE_ID_NOT_SET: 'INSTANCE_ID_NOT_SET',
  OUTSIDE_WINDOW: 'OUTSIDE_WINDOW',
  SESSION_TYPE_UNSUPPORTED: 'SESSION_TYPE_UNSUPPORTED',
  ACKNOWLEDGEMENT_OUTDATED: 'ACKNOWLEDGEMENT_OUTDATED',
  LIVE_INTENT_EXISTS: 'LIVE_INTENT_EXISTS',
  NO_ELIGIBLE_INPUTS: 'NO_ELIGIBLE_INPUTS',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  VALIDITY_TOO_SHORT: 'VALIDITY_TOO_SHORT',
  STAKE_KEY_NOT_SIGNED: 'STAKE_KEY_NOT_SIGNED',
  WITNESS_MISSING: 'WITNESS_MISSING',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
});

const MESSAGE_BY_CODE = Object.freeze({
  DEPOSIT_UNAVAILABLE: 'cannotStart',
  INSTANCE_ID_NOT_SET: 'cannotStart',
  OUTSIDE_WINDOW: 'cannotStart',
  SESSION_TYPE_UNSUPPORTED: 'sessionUnsupported',
  ACKNOWLEDGEMENT_OUTDATED: 'acknowledgementOutdated',
  NO_ELIGIBLE_INPUTS: 'notEnoughAda',
  INSUFFICIENT_FUNDS: 'notEnoughAda',
  VALIDITY_TOO_SHORT: 'validityTooShort',
  STAKE_KEY_NOT_SIGNED: 'walletUnsupported',
  WITNESS_MISSING: 'walletUnsupported',
  PROVIDER_UNAVAILABLE: 'providerUnavailable',
});

/** Messages after which the proposer is pointed to the hash option. */
const OFFER_HASH = new Set([
  'walletUnsupported',
  'walletUnreadable',
  'sessionUnsupported',
  'noWallet',
]);

/** Refusals after which the backend has already voided the intent. */
const VOIDED_BY_BACKEND = new Set(['STAKE_KEY_NOT_SIGNED', 'VALIDITY_TOO_SHORT']);

/**
 * @typedef {{ ok: boolean, status: number, data: any }} RequestResult
 * @typedef {(path: string, init: { method: string, body?: object }) => Promise<RequestResult>} RequestFn
 * @typedef {'state' | 'prepare' | 'witness' | 'cancel'} Phase
 * @typedef {(phase: Phase, ctx: { intentId?: string }) => string} UrlFor
 *
 * @typedef {object} Acknowledgement
 * @property {string} text
 * @property {string} label
 * @property {string} version
 * @property {string} hash
 *
 * @typedef {object} DepositState
 * @property {{ treasuryDonation: string | null, depositAddress: string | null, depositAmount: string | null }} requirement
 * @property {string | null} depositCode
 * @property {number | null} invalidBefore
 * @property {number | null} invalidHereafter
 * @property {string | null} invalidBeforeTime UTC time at which the `invalidBefore` slot begins.
 * @property {string | null} invalidHereafterTime UTC time at which the `invalidHereafter` slot begins.
 * @property {Acknowledgement | null} acknowledgement
 * @property {string[]} confirmedDeposits
 * @property {Record<string, string[]>} confirmedDepositDrafts Per transaction hash in `confirmedDeposits`, the ids of the proposer's own draft proposals that use it. A hash has no entry when the backend gave no valid list for it.
 *
 * @typedef {object} Intent
 * @property {string} id
 * @property {string} state
 * @property {string | null} txId
 * @property {number | null} validityEndTime Milliseconds since the epoch.
 *
 * @typedef {object} Message
 * @property {string} key A key of the labels.
 * @property {'error' | 'notice'} kind
 * @property {boolean} offerHash True when the proposer is pointed to the hash option.
 *
 * @typedef {object} Snapshot
 * @property {'loading' | 'ready' | 'busy' | 'settling' | 'loadFailed'} phase
 * @property {null | 'connecting' | 'checking' | 'listing' | 'preparing' | 'signing' | 'witnessing' | 'cancelling'} step
 * @property {Message | null} message
 * @property {DepositState | null} deposit
 * @property {import('../wallet/discover.js').WalletInfo[]} wallets
 * @property {string | null} wallet The selected wallet's key.
 * @property {boolean} acknowledged
 * @property {Intent | null} intent The live or last intent.
 * @property {boolean} intentLive
 * @property {number | null} retryAt When a new attempt becomes possible if a signed intent does not land.
 * @property {string} value The deposit transaction hash.
 * @property {{ available: boolean, reason: string | null }} walletPath
 * @property {boolean} canPay
 *
 * @typedef {object} ControllerOptions
 * @property {RequestFn} request
 * @property {UrlFor} urlFor
 * @property {number} networkId
 * @property {string} stakeAddress
 * @property {string} [preferredWallet] The `window.cardano` key of the wallet to select first, when it is listed and the user has not chosen one.
 * @property {(snapshot: Snapshot) => void} [onStateChange]
 * @property {(result: { state: 'confirmed', txHash: string } | { state: 'expired', txId: string | null }) => void} [onSettled]
 * @property {number} [pollInterval] Milliseconds between reads of the state while an intent settles.
 * @property {any} [root] The object holding `cardano`; `globalThis` by default.
 *
 * @typedef {object} DepositController
 * @property {() => void} start Starts listing wallets and reads the deposit state.
 * @property {() => Promise<void>} reload Reads the deposit state again.
 * @property {() => void} refresh Re-reads `networkId`, `stakeAddress` and `preferredWallet` from the options.
 * @property {(key: string) => void} selectWallet
 * @property {(checked: boolean) => void} setAcknowledged
 * @property {(value: string) => void} setValue
 * @property {(txHash: string) => void} useDeposit Sets the value to one of `deposit.confirmedDeposits`.
 * @property {() => Promise<void>} pay Runs the wallet path once.
 * @property {() => Promise<void>} cancel Voids a `prepared` intent.
 * @property {(listener: (snapshot: Snapshot) => void) => () => void} subscribe
 * @property {Snapshot} snapshot
 * @property {() => void} destroy Stops polling and wallet listing; later results are ignored.
 */

/**
 * @param {string} key
 * @param {'error' | 'notice'} [kind]
 * @returns {Message}
 */
function message(key, kind = 'error') {
  return { key, kind, offerHash: OFFER_HASH.has(key) };
}

class Failure extends Error {
  /** @param {string} key */
  constructor(key) {
    super(key);
    this.key = key;
  }
}

/**
 * The message for a refused or failed request.
 *
 * @param {RequestResult & { unreachable?: boolean }} result
 */
export function refusalMessage(result) {
  if (result.unreachable) return 'requestFailed';
  const code = result.data?.code;
  if (typeof code === 'string' && Object.hasOwn(MESSAGE_BY_CODE, code)) {
    return MESSAGE_BY_CODE[/** @type {keyof typeof MESSAGE_BY_CODE} */ (code)];
  }
  if (result.status === 503) return 'providerUnavailable';
  return 'cannotStart';
}

/** @param {unknown} value */
function readTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const time = Date.parse(value);
    if (Number.isFinite(time)) return time;
  }
  return null;
}

/**
 * Returns an ISO 8601 UTC time with whole seconds and a `Z` suffix, or null.
 *
 * @param {unknown} value
 */
function readUtcTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + 'Z' !== value ? null : value;
}

/**
 * Maps each valid transaction hash to its `draftProposalIds`, where that is an array of strings.
 *
 * @param {any[]} entries
 * @returns {Record<string, string[]>}
 */
function readDraftIds(entries) {
  /** @type {Record<string, string[]>} */
  const found = {};
  for (const entry of entries) {
    const ids = entry?.draftProposalIds;
    if (
      !isTxHash(entry?.txHash) ||
      !Array.isArray(ids) ||
      !ids.every((id) => typeof id === 'string')
    ) {
      continue;
    }
    const hash = entry.txHash.toLowerCase();
    if (!Object.hasOwn(found, hash)) found[hash] = [...ids];
  }
  return found;
}

/** @param {unknown} value */
function readSlot(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * @param {any} raw
 * @returns {Intent | null}
 */
function readIntent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if ((typeof raw.id !== 'string' && typeof raw.id !== 'number') || typeof raw.state !== 'string') {
    return null;
  }
  return {
    id: String(raw.id),
    state: raw.state,
    txId: isTxHash(raw.txId) ? raw.txId.toLowerCase() : null,
    validityEndTime: readTime(raw.validityEndTime),
  };
}

/**
 * @param {any} raw
 * @returns {Acknowledgement | null}
 */
function readAcknowledgement(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { text, label, version, hash } = raw;
  if (typeof text !== 'string' || typeof label !== 'string' || typeof hash !== 'string')
    return null;
  if (typeof version !== 'string' && typeof version !== 'number') return null;
  return { text, label, version: String(version), hash };
}

/**
 * @param {any} data
 * @returns {DepositState}
 */
function readDepositState(data) {
  const requirement = data?.requirement ?? {};
  const confirmed = Array.isArray(data?.confirmedDeposits) ? data.confirmedDeposits : [];
  return {
    requirement: {
      treasuryDonation: readLovelace(requirement.treasuryDonation),
      depositAddress:
        typeof requirement.depositAddress === 'string' && requirement.depositAddress !== ''
          ? requirement.depositAddress
          : null,
      depositAmount: readLovelace(requirement.depositAmount),
    },
    depositCode: typeof data?.depositCode === 'string' ? data.depositCode : null,
    invalidBefore: readSlot(data?.invalidBefore),
    invalidHereafter: readSlot(data?.invalidHereafter),
    invalidBeforeTime: readUtcTime(data?.invalidBeforeTime),
    invalidHereafterTime: readUtcTime(data?.invalidHereafterTime),
    acknowledgement: readAcknowledgement(data?.acknowledgement),
    confirmedDepositDrafts: readDraftIds(confirmed),
    confirmedDeposits: [
      ...new Set(
        confirmed
          .map((/** @type {any} */ entry) => entry?.txHash)
          .filter(isTxHash)
          .map((/** @type {string} */ hash) => hash.toLowerCase()),
      ),
    ],
  };
}

/**
 * @param {Acknowledgement | null | undefined} a
 * @param {Acknowledgement | null | undefined} b
 */
function sameAcknowledgement(a, b) {
  return !!a && !!b && a.version === b.version && a.hash === b.hash && a.text === b.text;
}

const yieldToRender = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A headless deposit controller: a state machine whose only data access is `options.request`.
 * It keeps nothing in browser storage; everything it shows comes from the `state` route.
 * `options` is read on use, so getters on it may return current values.
 *
 * @param {ControllerOptions} options
 * @returns {DepositController}
 */
export function createDepositController(options) {
  const root = options.root ?? globalThis;
  const pollInterval = options.pollInterval ?? 10_000;

  /** @type {Set<(snapshot: Snapshot) => void>} */
  const listeners = new Set();
  /** @type {ReturnType<typeof listWallets> | null} */
  let walletList = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let pollTimer = null;
  /** @type {Readonly<import('../wallet/connect.js').ConnectedWallet> | null} */
  let connected = null;
  /** @type {string | null} */
  let blockedReason = null;
  let destroyed = false;
  /** @type {string | null} The intent whose transaction id was last written to `value`. */
  let filledFor = null;
  /** The user picked the selected wallet; the preference no longer replaces it. */
  let walletChosen = false;

  /** @type {Snapshot} */
  let snapshot = derive({
    phase: 'loading',
    step: null,
    message: null,
    deposit: null,
    wallets: [],
    wallet: null,
    acknowledged: false,
    intent: null,
    intentLive: false,
    retryAt: null,
    value: '',
    walletPath: { available: false, reason: null },
    canPay: false,
  });

  function configured() {
    return Number.isInteger(options.networkId) && rewardAddressHex(options.stakeAddress) !== null;
  }

  /**
   * @param {Snapshot} next
   * @returns {Snapshot}
   */
  function derive(next) {
    const intentLive = !!next.intent && LIVE_INTENT_STATES.includes(next.intent.state);
    /** @type {string | null} */
    let reason = null;
    if (!configured()) reason = 'notConfigured';
    else if (blockedReason) reason = blockedReason;
    else if (next.phase === 'loading' || next.phase === 'loadFailed') reason = null;
    else if (!next.deposit?.acknowledgement) reason = 'cannotStart';
    else if (next.wallets.length === 0) reason = 'noWallet';
    const available = reason === null && next.phase !== 'loading' && next.phase !== 'loadFailed';
    const canPay =
      available &&
      next.phase === 'ready' &&
      next.acknowledged &&
      next.wallet !== null &&
      next.value === '' &&
      (!intentLive || next.intent?.state === 'prepared');
    return Object.freeze({ ...next, intentLive, walletPath: { available, reason }, canPay });
  }

  /** @param {Partial<Snapshot>} patch */
  function update(patch) {
    if (destroyed) return;
    snapshot = derive({ ...snapshot, ...patch });
    options.onStateChange?.(snapshot);
    for (const listener of listeners) listener(snapshot);
  }

  /**
   * @param {Phase} phase
   * @param {{ intentId?: string }} ctx
   * @param {string} method
   * @param {object} [body]
   * @returns {Promise<RequestResult & { unreachable?: boolean }>}
   */
  async function call(phase, ctx, method, body) {
    try {
      const path = options.urlFor(phase, ctx);
      const result = await options.request(
        path,
        body === undefined ? { method } : { method, body },
      );
      if (!result || typeof result !== 'object') return { ok: false, status: 0, data: null };
      return {
        ok: result.ok === true,
        status: Number(result.status) || 0,
        data: result.data ?? null,
      };
    } catch {
      return { ok: false, status: 0, data: null, unreachable: true };
    }
  }

  function stopPolling() {
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = null;
  }

  function schedulePoll() {
    stopPolling();
    if (!destroyed) pollTimer = setTimeout(poll, pollInterval);
  }

  /**
   * The value to write once per intent, when its transaction id is on its way to the chain.
   *
   * @param {Intent | null} intent
   * @returns {{ value?: string }}
   */
  function fillPatch(intent) {
    if (!intent?.txId || filledFor === intent.id) return {};
    if (intent.state !== 'submitted' && intent.state !== 'on_chain') return {};
    filledFor = intent.id;
    return { value: intent.txId };
  }

  /**
   * @param {any} data
   * @param {{ untick?: boolean }} [flags]
   */
  function applyState(data, { untick = false } = {}) {
    const deposit = readDepositState(data);
    const intent = readIntent(data?.intent);
    blockedReason =
      data?.walletPath?.available === false
        ? data.walletPath.reason === REFUSAL_CODES.SESSION_TYPE_UNSUPPORTED
          ? 'sessionUnsupported'
          : 'cannotStart'
        : null;
    const keepTick =
      !untick && sameAcknowledgement(snapshot.deposit?.acknowledgement, deposit.acknowledgement);
    const signed = !!intent && SIGNED_INTENT_STATES.includes(intent.state);
    update({
      phase: signed ? 'settling' : 'ready',
      step: null,
      deposit,
      intent,
      acknowledged: keepTick && snapshot.acknowledged,
      retryAt:
        signed && intent.validityEndTime !== null ? intent.validityEndTime + RETRY_MARGIN_MS : null,
      ...fillPatch(intent),
    });
    if (signed) schedulePoll();
    else stopPolling();
  }

  /**
   * Reads the state route and applies it. Returns false when the read failed.
   *
   * @param {{ untick?: boolean, initial?: boolean }} [flags]
   */
  async function load({ untick = false, initial = false } = {}) {
    const result = await call('state', {}, 'GET');
    if (destroyed) return false;
    if (result.ok) {
      applyState(result.data, { untick });
      return true;
    }
    if (result.data?.code === REFUSAL_CODES.SESSION_TYPE_UNSUPPORTED) {
      blockedReason = 'sessionUnsupported';
      update({ phase: 'ready', step: null });
      return true;
    }
    if (initial || snapshot.deposit === null) {
      update({ phase: 'loadFailed', step: null, message: message(refusalMessage(result)) });
    }
    return false;
  }

  async function poll() {
    pollTimer = null;
    const watching = snapshot.intent;
    const result = await call('state', {}, 'GET');
    if (destroyed) return;
    if (!result.ok) {
      schedulePoll();
      return;
    }
    const intent = readIntent(result.data?.intent);
    applyState(result.data);
    if (!intent || !watching || intent.id !== watching.id) return;
    if (intent.state === 'confirmed' && intent.txId) {
      update({ value: intent.txId, message: message('confirmed', 'notice') });
      options.onSettled?.({ state: 'confirmed', txHash: intent.txId });
    } else if (intent.state === 'expired') {
      update({
        message: message('expired', 'notice'),
        ...(intent.txId && snapshot.value === intent.txId ? { value: '' } : {}),
      });
      options.onSettled?.({ state: 'expired', txId: intent.txId });
    }
  }

  /** @param {Intent} intent */
  function enterSettling(intent) {
    update({
      phase: 'settling',
      step: null,
      intent,
      retryAt: intent.validityEndTime !== null ? intent.validityEndTime + RETRY_MARGIN_MS : null,
      ...fillPatch(intent),
    });
    schedulePoll();
  }

  /**
   * Connects, checks the network and the reward address, and keeps the connection.
   * An account change during the connection is answered by connecting again.
   *
   * @param {string} key
   * @param {boolean} [report] Show the checking step.
   */
  async function connectChecked(key, report = false) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const wallet = await connectWallet(key, { networkId: options.networkId, root });
        if (report) update({ step: 'checking' });
        const rewardAddresses = await wallet.getRewardAddresses();
        if (!includesRewardAddress(rewardAddresses, options.stakeAddress)) {
          throw new Failure('notProposerWallet');
        }
        connected = wallet;
        return wallet;
      } catch (error) {
        if (error instanceof Failure) throw error;
        if (error instanceof WrongNetworkError) throw new Failure('wrongNetwork');
        if (error instanceof WalletNotFoundError) throw new Failure('noWallet');
        const { code } = normalizeWalletError(error);
        if (code === APIErrorCode.AccountChange && attempt < 2) continue;
        if (code === APIErrorCode.Refused) throw new Failure('declined');
        throw new Failure('walletError');
      }
    }
  }

  /**
   * Runs a wallet call. On a CIP-0030 `AccountChange` error (section Error Types) it connects
   * again, repeats the network and reward address checks, and repeats the call, showing no error.
   *
   * @template T
   * @param {string} key
   * @param {(wallet: Readonly<import('../wallet/connect.js').ConnectedWallet>) => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async function withAccountChange(key, fn) {
    for (let attempt = 0; ; attempt += 1) {
      const wallet = connected ?? (await connectChecked(key));
      try {
        return await fn(wallet);
      } catch (error) {
        if (normalizeWalletError(error).code === APIErrorCode.AccountChange && attempt < 2) {
          connected = null;
          await connectChecked(key);
          continue;
        }
        throw error;
      }
    }
  }

  /**
   * Maps a `signTx` error (CIP-0030, sections `api.signTx` and Error Types): `UserDeclined` is a
   * decline; `ProofGeneration` means the wallet could not sign, as does `InvalidRequest` for a
   * transaction it cannot read.
   *
   * @param {unknown} error
   */
  function signFailure(error) {
    if (error instanceof Failure) return error;
    const { code } = normalizeWalletError(error);
    if (code === TxSignErrorCode.UserDeclined) return new Failure('declined');
    if (code === TxSignErrorCode.ProofGeneration || code === APIErrorCode.InvalidRequest) {
      return new Failure('walletUnsupported');
    }
    return new Failure('walletError');
  }

  /** @param {string} signedTx */
  function handOff(signedTx) {
    const wallet = connected;
    if (!wallet) return;
    // The backend submits; the wallet's copy only lets it show the transaction as pending.
    Promise.resolve()
      .then(() => wallet.submitTx(signedTx))
      .catch(() => {});
  }

  async function pay() {
    if (destroyed || !snapshot.canPay || !snapshot.wallet) return;
    const key = snapshot.wallet;
    const acknowledgement = /** @type {Acknowledgement} */ (snapshot.deposit?.acknowledgement);
    /** @type {string | null} */
    let preparedId = null;
    /** @type {string | null} */
    let refusalCode = null;
    let askedBackend = false;

    try {
      update({ phase: 'busy', step: 'connecting', message: null });
      connected = null;
      await connectChecked(key, true);

      update({ step: 'listing' });
      let utxos;
      try {
        utxos = await withAccountChange(key, (wallet) => wallet.getUtxos());
      } catch (error) {
        throw error instanceof Failure ? error : new Failure('walletError');
      }
      const read = utxos.map(readUtxoRef);
      // A UTxO whose head cannot be read stops the attempt; no reference is guessed.
      if (read.includes(null)) throw new Failure('walletUnreadable');
      const refs = [...new Set(read)].slice(0, MAX_UTXO_REFS);
      if (refs.length === 0) throw new Failure('notEnoughAda');

      update({ step: 'preparing' });
      askedBackend = true;
      const prepared = await call('prepare', {}, 'POST', {
        utxoRefs: refs,
        walletName: key,
        acknowledgement: { version: acknowledgement.version, hash: acknowledgement.hash },
      });
      if (destroyed) return;
      if (!prepared.ok) {
        refusalCode = prepared.data?.code ?? null;
        if (refusalCode === REFUSAL_CODES.LIVE_INTENT_EXISTS) {
          await load();
          if (!destroyed && !snapshot.intentLive) update({ message: message('cannotStart') });
          return;
        }
        if (refusalCode === REFUSAL_CODES.ACKNOWLEDGEMENT_OUTDATED) {
          await load({ untick: true });
          update({ acknowledged: false, message: message('acknowledgementOutdated') });
          return;
        }
        throw new Failure(refusalMessage(prepared));
      }

      const intent = readIntent(prepared.data?.intent);
      const tx = prepared.data?.tx;
      if (!intent || (intent.state === 'prepared' && typeof tx !== 'string')) {
        throw new Failure('cannotStart');
      }
      if (intent.state !== 'prepared') {
        if (SIGNED_INTENT_STATES.includes(intent.state)) enterSettling(intent);
        return;
      }
      preparedId = intent.id;

      // The transaction id is on screen before the wallet is asked to sign.
      update({ step: 'signing', intent, retryAt: null });
      await yieldToRender();
      if (destroyed) return;

      let witness;
      try {
        // partialSign true: the wallet signs only for its keys (CIP-0030, section `api.signTx`).
        witness = await withAccountChange(key, (wallet) => wallet.signTx(tx, true));
      } catch (error) {
        throw signFailure(error);
      }

      update({ step: 'witnessing' });
      // The wallet's answer is sent as it came: a witness set, or a whole transaction.
      const witnessed = await call('witness', { intentId: intent.id }, 'POST', { witness });
      if (destroyed) return;
      if (!witnessed.ok) {
        refusalCode = witnessed.data?.code ?? null;
        throw new Failure(refusalMessage(witnessed));
      }
      preparedId = null;
      if (typeof witnessed.data?.tx === 'string') handOff(witnessed.data.tx);
      const signed = readIntent(witnessed.data?.intent);
      enterSettling(
        signed && signed.id === intent.id ? signed : { ...intent, state: 'submitting' },
      );
    } catch (error) {
      if (destroyed) return;
      const failure = error instanceof Failure ? error : new Failure('walletError');
      if (preparedId !== null && !(refusalCode && VOIDED_BY_BACKEND.has(refusalCode))) {
        update({ step: 'cancelling' });
        await call('cancel', { intentId: preparedId }, 'DELETE');
      }
      if (askedBackend) await load();
      if (destroyed || snapshot.phase === 'settling') return;
      update({ phase: 'ready', step: null, message: message(failure.key) });
    } finally {
      if (!destroyed && snapshot.phase === 'busy') update({ phase: 'ready', step: null });
    }
  }

  async function cancel() {
    const intent = snapshot.intent;
    if (destroyed || snapshot.phase !== 'ready' || !intent || intent.state !== 'prepared') return;
    update({ phase: 'busy', step: 'cancelling', message: null });
    const result = await call('cancel', { intentId: intent.id }, 'DELETE');
    if (destroyed) return;
    await load();
    if (destroyed) return;
    if (snapshot.phase === 'busy') update({ phase: 'ready', step: null });
    if (!result.ok) update({ message: message(refusalMessage(result)) });
  }

  /**
   * The wallet to select among those listed: the current one while a payment is in progress, else the user's choice if still listed, else the
   * preferred wallet if listed, else the current one if listed, else the only one, else none.
   *
   * @param {import('../wallet/discover.js').WalletInfo[]} wallets
   * @returns {string | null}
   */
  function pickWallet(wallets) {
    if (snapshot.phase === 'busy' && snapshot.wallet !== null) return snapshot.wallet;
    const keys = wallets.map((wallet) => wallet.key);
    const current = snapshot.wallet !== null && keys.includes(snapshot.wallet);
    if (walletChosen && !current) walletChosen = false;
    if (walletChosen) return snapshot.wallet;
    const preferred = options.preferredWallet;
    if (typeof preferred === 'string' && keys.includes(preferred)) return preferred;
    if (current) return snapshot.wallet;
    return wallets.length === 1 ? wallets[0].key : null;
  }

  return {
    /** Starts listing wallets and reads the deposit state. */
    start() {
      if (destroyed || walletList) return;
      walletList = listWallets(
        (wallets) => {
          update({ wallets, wallet: pickWallet(wallets) });
        },
        { root },
      );
      void load({ initial: true });
    },
    /** Reads the deposit state again, keeping the current message unless it succeeds. */
    async reload() {
      if (destroyed || snapshot.phase === 'busy') return;
      if (await load()) update({ message: null });
    },
    /** Re-reads `networkId`, `stakeAddress` and `preferredWallet` from the options. */
    refresh() {
      const wallet = pickWallet(snapshot.wallets);
      if (wallet !== snapshot.wallet) connected = null;
      update({ wallet });
    },
    /** @param {string} key */
    selectWallet(key) {
      if (snapshot.phase === 'busy' || !snapshot.wallets.some((wallet) => wallet.key === key)) {
        return;
      }
      if (key !== snapshot.wallet) connected = null;
      walletChosen = true;
      update({ wallet: key });
    },
    /** @param {boolean} checked */
    setAcknowledged(checked) {
      if (snapshot.phase === 'busy') return;
      const clear = snapshot.message?.key === 'acknowledgementOutdated';
      update({ acknowledged: checked === true, ...(clear ? { message: null } : {}) });
    },
    /** @param {string} value */
    setValue(value) {
      const next = typeof value === 'string' ? value : '';
      if (next !== snapshot.value) update({ value: next });
    },
    /** @param {string} txHash One of `snapshot.deposit.confirmedDeposits`. */
    useDeposit(txHash) {
      if (snapshot.deposit?.confirmedDeposits.includes(txHash)) update({ value: txHash });
    },
    pay,
    cancel,
    /**
     * @param {(snapshot: Snapshot) => void} listener
     * @returns {() => void}
     */
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot);
      return () => listeners.delete(listener);
    },
    get snapshot() {
      return snapshot;
    },
    /** Stops polling and wallet listing; later results are ignored. */
    destroy() {
      destroyed = true;
      stopPolling();
      walletList?.stop();
      listeners.clear();
    },
  };
}
