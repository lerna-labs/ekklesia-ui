import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_UTXO_REFS,
  RETRY_MARGIN_MS,
  REFUSAL_CODES,
  createDepositController,
} from '../src/lib/deposit/index.js';
import {
  ACK,
  OTHER_REWARD_HEX,
  PATHS,
  SIGNED_TX,
  STAKE_ADDRESS,
  STAKE_ADDRESS_HEX,
  TX_ID,
  UNSIGNED_TX,
  WHOLE_TX,
  WITNESS_SET,
  createBackend,
  createFakeWallet,
  flush,
  hash,
  install,
  uninstallAll,
  urlFor,
  utxos,
} from './fakes.js';

/** @type {ReturnType<typeof createDepositController>[]} */
let controllers = [];

/**
 * @param {ReturnType<typeof createBackend>} backend
 * @param {Partial<import('../src/lib/deposit/controller.js').ControllerOptions>} [extra]
 */
function start(backend, extra = {}) {
  const controller = createDepositController({
    request: backend.request,
    urlFor,
    networkId: 0,
    stakeAddress: STAKE_ADDRESS,
    pollInterval: 5,
    ...extra,
  });
  controllers.push(controller);
  controller.start();
  return controller;
}

/** @param {ReturnType<typeof createDepositController>} controller */
async function ready(controller) {
  await vi.waitFor(() => expect(controller.snapshot.phase).not.toBe('loading'));
}

/**
 * Starts a controller with one wallet installed, ticks the acknowledgement and selects it.
 *
 * @param {Parameters<typeof createFakeWallet>[0]} [walletOptions]
 */
async function armed(walletOptions) {
  const backend = createBackend();
  const fake = createFakeWallet(walletOptions);
  install('fake', fake.wallet);
  const onSettled = vi.fn();
  const controller = start(backend, { onSettled });
  await ready(controller);
  controller.setAcknowledged(true);
  return { backend, fake, controller, onSettled };
}

/** @param {ReturnType<typeof createBackend>} backend */
const methods = (backend) => backend.calls.map((c) => `${c.method} ${c.path}`);

beforeEach(() => {
  controllers = [];
});

afterEach(() => {
  for (const controller of controllers) controller.destroy();
  uninstallAll();
});

describe('reading the state', () => {
  it('reads the deposit state on start and shows the acknowledgement unticked', async () => {
    const backend = createBackend();
    install('fake', createFakeWallet().wallet);
    const controller = start(backend);
    await ready(controller);
    expect(methods(backend)).toEqual([`GET ${PATHS.state}`]);
    const { snapshot } = controller;
    expect(snapshot.deposit?.acknowledgement).toEqual(ACK);
    expect(snapshot.acknowledged).toBe(false);
    expect(snapshot.deposit?.depositCode).toBe(backend.state.depositCode);
    expect(snapshot.deposit?.invalidBefore).toBe(backend.state.invalidBefore);
    expect(snapshot.deposit?.invalidHereafter).toBe(backend.state.invalidHereafter);
    expect(snapshot.deposit?.invalidBeforeTime).toBe('2026-12-11T00:00:00Z');
    expect(snapshot.deposit?.invalidHereafterTime).toBe('2026-12-18T00:00:00Z');
    expect(snapshot.walletPath).toEqual({ available: true, reason: null });
    expect(snapshot.wallet).toBe('fake');
  });

  it.each([
    ['absent', undefined],
    ['not a string', 1765546779],
    ['not UTC', '2026-12-11T00:00:00+01:00'],
    ['with fractions', '2026-12-11T00:00:00.5Z'],
    ['not a date', '2026-13-45T25:61:61Z'],
    ['a day that does not exist', '2026-02-30T00:00:00Z'],
  ])('treats a %s window time as null', async (_name, bad) => {
    const backend = createBackend();
    backend.state.invalidBeforeTime = bad;
    backend.state.invalidHereafterTime = bad;
    install('fake', createFakeWallet().wallet);
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.deposit?.invalidBeforeTime).toBeNull();
    expect(controller.snapshot.deposit?.invalidHereafterTime).toBeNull();
    expect(controller.snapshot.deposit?.invalidBefore).toBe(backend.state.invalidBefore);
  });

  it('does not call prepare before the box is ticked', async () => {
    const { controller, backend, fake } = await armed();
    controller.setAcknowledged(false);
    await controller.pay();
    expect(methods(backend)).toEqual([`GET ${PATHS.state}`]);
    expect(fake.wallet.enable).not.toHaveBeenCalled();
  });

  it('resumes a live signed intent without a message and without the wallet', async () => {
    const backend = createBackend();
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    backend.state.intent = {
      id: 'intent-7',
      state: 'on_chain',
      txId: TX_ID,
      validityEndTime: backend.validityEndTime,
    };
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.phase).toBe('settling');
    expect(controller.snapshot.intentLive).toBe(true);
    expect(controller.snapshot.message).toBeNull();
    expect(controller.snapshot.retryAt).toBe(Date.parse(backend.validityEndTime) + RETRY_MARGIN_MS);
    await vi.waitFor(() =>
      expect(backend.calls.filter((c) => c.method === 'GET').length).toBeGreaterThan(2),
    );
    expect(fake.wallet.enable).not.toHaveBeenCalled();
  });

  it('resumes a prepared intent so it can be cancelled', async () => {
    const backend = createBackend();
    install('fake', createFakeWallet().wallet);
    backend.state.intent = { id: 'intent-1', state: 'prepared', txId: TX_ID };
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.intentLive).toBe(true);
    await controller.cancel();
    expect(methods(backend)).toContain(`DELETE ${PATHS.prepare}/intent-1`);
    expect(controller.snapshot.intentLive).toBe(false);
  });

  it('reads the draft proposal ids of each confirmed deposit, and only valid lists', async () => {
    const backend = createBackend();
    backend.state.confirmedDeposits = [
      { txHash: hash(0x31), draftProposalIds: ['p-1', 'p-2'] },
      { txHash: hash(0x32), draftProposalIds: [] },
      { txHash: hash(0x33) },
      { txHash: hash(0x34), draftProposalIds: 'p-1' },
      { txHash: hash(0x35), draftProposalIds: ['p-1', 7] },
    ];
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.deposit?.confirmedDepositDrafts).toEqual({
      [hash(0x31)]: ['p-1', 'p-2'],
      [hash(0x32)]: [],
    });
    expect(controller.snapshot.deposit?.confirmedDeposits).toHaveLength(5);
  });

  it('offers each unused confirmed deposit as the value', async () => {
    const backend = createBackend();
    backend.state.confirmedDeposits = [{ txHash: hash(0x31) }, { txHash: hash(0x32) }];
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.deposit?.confirmedDeposits).toEqual([hash(0x31), hash(0x32)]);
    controller.useDeposit(hash(0x32));
    expect(controller.snapshot.value).toBe(hash(0x32));
    controller.useDeposit(hash(0x33));
    expect(controller.snapshot.value).toBe(hash(0x32));
  });

  it('shows only the hash option when no wallet is found', async () => {
    const controller = start(createBackend());
    await ready(controller);
    expect(controller.snapshot.walletPath).toEqual({ available: false, reason: 'noWallet' });
  });

  it('shows only the hash option when the state says the session cannot use the wallet path', async () => {
    const backend = createBackend();
    backend.state.walletPath = { available: false, reason: 'SESSION_TYPE_UNSUPPORTED' };
    install('fake', createFakeWallet().wallet);
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.walletPath).toEqual({
      available: false,
      reason: 'sessionUnsupported',
    });
  });

  it('shows only the hash option when the state route refuses the session type', async () => {
    const backend = createBackend();
    backend.refuse.state = { status: 403, code: REFUSAL_CODES.SESSION_TYPE_UNSUPPORTED };
    install('fake', createFakeWallet().wallet);
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.walletPath.reason).toBe('sessionUnsupported');
  });

  it('does not start the wallet path without networkId', async () => {
    const backend = createBackend();
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    const controller = start(backend, { networkId: /** @type {any} */ (undefined) });
    await ready(controller);
    controller.setAcknowledged(true);
    expect(controller.snapshot.walletPath).toEqual({ available: false, reason: 'notConfigured' });
    await controller.pay();
    expect(fake.wallet.enable).not.toHaveBeenCalled();
    expect(methods(backend)).toEqual([`GET ${PATHS.state}`]);
  });

  it('reports a state read that fails', async () => {
    const backend = createBackend();
    backend.refuse.state = { status: 503, code: REFUSAL_CODES.PROVIDER_UNAVAILABLE };
    const controller = start(backend);
    await ready(controller);
    expect(controller.snapshot.phase).toBe('loadFailed');
    expect(controller.snapshot.message?.key).toBe('providerUnavailable');
    await controller.reload();
    expect(controller.snapshot.phase).toBe('ready');
    expect(controller.snapshot.message).toBeNull();
  });
});

describe('the wallet path', () => {
  it('runs prepare, signTx and witness in order and settles on confirmed', async () => {
    const { backend, fake, controller, onSettled } = await armed();
    /** @type {any} */
    let shownBeforeSigning = null;
    fake.api.signTx.mockImplementation(async () => {
      shownBeforeSigning = {
        step: controller.snapshot.step,
        txId: controller.snapshot.intent?.txId,
      };
      return WITNESS_SET;
    });

    await controller.pay();

    expect(methods(backend)).toEqual([
      `GET ${PATHS.state}`,
      `POST ${PATHS.prepare}`,
      `POST ${PATHS.prepare}/intent-1/witness`,
    ]);
    expect(controller.snapshot.intent?.state).toBe('submitting');
    await vi.waitFor(() => expect(methods(backend)[3]).toBe(`GET ${PATHS.state}`));
    const prepare = backend.calls[1].body;
    expect(prepare).toEqual({
      utxoRefs: [0, 1, 2].map((i) => `${hash(0x40 + i)}#${i}`),
      walletName: 'fake',
      acknowledgement: { version: ACK.version, hash: ACK.hash },
    });
    expect(shownBeforeSigning).toEqual({ step: 'signing', txId: TX_ID });
    expect(fake.api.signTx).toHaveBeenCalledWith(UNSIGNED_TX, true);
    expect(backend.calls[2].body).toEqual({ witness: WITNESS_SET });
    await vi.waitFor(() => expect(fake.api.submitTx).toHaveBeenCalledWith(SIGNED_TX));
    expect(controller.snapshot.phase).toBe('settling');
    expect(controller.snapshot.retryAt).toBe(Date.parse(backend.validityEndTime) + RETRY_MARGIN_MS);

    backend.state.intent = { ...backend.state.intent, state: 'on_chain' };
    await flush();
    backend.state.intent = { ...backend.state.intent, state: 'confirmed' };
    await vi.waitFor(() =>
      expect(onSettled).toHaveBeenCalledWith({ state: 'confirmed', txHash: TX_ID }),
    );
    expect(controller.snapshot.value).toBe(TX_ID);
    expect(controller.snapshot.message).toEqual({
      key: 'confirmed',
      kind: 'notice',
      offerHash: false,
    });
    expect(controller.snapshot.canPay).toBe(false);
  });

  it('sends a whole-transaction answer from signTx to witness unchanged', async () => {
    const { backend, fake, controller } = await armed();
    fake.api.signTx.mockResolvedValue(WHOLE_TX);
    await controller.pay();
    expect(backend.calls[2].body).toEqual({ witness: WHOLE_TX });
  });

  it('ignores a failing submitTx', async () => {
    const { fake, controller } = await armed();
    fake.api.submitTx.mockRejectedValue({ code: 2, info: 'send failed' });
    await controller.pay();
    await vi.waitFor(() => expect(fake.api.submitTx).toHaveBeenCalled());
    await flush();
    expect(controller.snapshot.phase).toBe('settling');
    expect(controller.snapshot.message).toBeNull();
  });

  it('sends at most the reference limit, each reference once', async () => {
    const list = utxos(MAX_UTXO_REFS + 30);
    const { backend, controller } = await armed({ list: [...list, list[0]] });
    await controller.pay();
    const refs = backend.calls[1].body.utxoRefs;
    expect(refs).toHaveLength(MAX_UTXO_REFS);
    expect(new Set(refs).size).toBe(MAX_UTXO_REFS);
  });

  it('refuses a wallet on the wrong network before anything is built', async () => {
    const { backend, fake, controller } = await armed({ networkId: 1 });
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('wrongNetwork');
    expect(fake.api.getUtxos).not.toHaveBeenCalled();
    expect(methods(backend)).toEqual([`GET ${PATHS.state}`]);
  });

  it('refuses a wallet without the session stake address before anything is built', async () => {
    const { backend, fake, controller } = await armed({ rewardAddresses: [OTHER_REWARD_HEX] });
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('notProposerWallet');
    expect(fake.api.getUtxos).not.toHaveBeenCalled();
    expect(methods(backend)).toEqual([`GET ${PATHS.state}`]);
  });

  it('accepts the stake address anywhere in the reward address list', async () => {
    const { backend, controller } = await armed({
      rewardAddresses: [OTHER_REWARD_HEX, STAKE_ADDRESS_HEX],
    });
    await controller.pay();
    expect(methods(backend)).toContain(`POST ${PATHS.prepare}`);
  });

  it('reconnects and re-checks on an account change, without a message', async () => {
    const { backend, fake, controller } = await armed();
    fake.api.getUtxos.mockRejectedValueOnce({ code: -4, info: 'account changed' });
    fake.api.signTx.mockRejectedValueOnce(
      Object.assign(new Error('changed'), { code: -4, info: 'account changed' }),
    );
    await controller.pay();
    expect(fake.wallet.enable).toHaveBeenCalledTimes(3);
    expect(fake.api.getRewardAddresses).toHaveBeenCalledTimes(3);
    expect(fake.api.signTx).toHaveBeenCalledTimes(2);
    expect(methods(backend)).toContain(`POST ${PATHS.prepare}/intent-1/witness`);
    expect(controller.snapshot.message).toBeNull();
  });

  it('shows the re-check result when the new account is not the proposer', async () => {
    const { fake, controller } = await armed();
    fake.api.getUtxos.mockRejectedValueOnce({ code: -4, info: 'account changed' });
    fake.api.getRewardAddresses
      .mockResolvedValueOnce([STAKE_ADDRESS_HEX])
      .mockResolvedValue([OTHER_REWARD_HEX]);
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('notProposerWallet');
  });

  it('cancels the prepared intent when the proposer declines, and allows a new attempt at once', async () => {
    const { backend, fake, controller } = await armed();
    fake.api.signTx.mockRejectedValueOnce({ code: 2, info: 'user declined' });
    await controller.pay();
    expect(methods(backend)).toContain(`DELETE ${PATHS.prepare}/intent-1`);
    expect(controller.snapshot.message).toEqual({
      key: 'declined',
      kind: 'error',
      offerHash: false,
    });
    expect(controller.snapshot.intentLive).toBe(false);
    expect(controller.snapshot.canPay).toBe(true);
  });

  it.each([
    ['ProofGeneration', { code: 1, info: 'cannot sign' }],
    ['InvalidRequest', { code: -1, info: 'unknown field' }],
  ])('says the wallet does not support the transaction on %s', async (_name, thrown) => {
    const { backend, fake, controller } = await armed();
    fake.api.signTx.mockRejectedValueOnce(thrown);
    await controller.pay();
    expect(controller.snapshot.message).toEqual({
      key: 'walletUnsupported',
      kind: 'error',
      offerHash: true,
    });
    expect(methods(backend)).toContain(`DELETE ${PATHS.prepare}/intent-1`);
    expect(fake.api.signTx).toHaveBeenCalledTimes(1);
  });

  it('reports any other signing error and allows a new attempt', async () => {
    const { fake, controller } = await armed();
    fake.api.signTx.mockRejectedValueOnce('something odd');
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('walletError');
    expect(controller.snapshot.canPay).toBe(true);
  });

  it('reports a refused connection as a decline', async () => {
    const { fake, controller } = await armed();
    fake.wallet.enable.mockRejectedValueOnce({ code: -3, info: 'user rejected' });
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('declined');
  });

  it.each([
    ['an indefinite-length array', `9f825820${hash(9)}00ff`],
    ['a tag', `d81882825820${hash(9)}00`],
    ['a short buffer', `82825820${hash(9)}`],
    ['a 31-byte hash', `8282581f${'aa'.repeat(31)}0000`],
  ])(
    'stops before prepare when one UTxO has %s, offering the hash option',
    async (_name, unreadable) => {
      const list = [...utxos(3), unreadable];
      const { backend, controller } = await armed({ list });
      await controller.pay();
      expect(controller.snapshot.message).toEqual({
        key: 'walletUnreadable',
        kind: 'error',
        offerHash: true,
      });
      expect(controller.snapshot.phase).toBe('ready');
      expect(methods(backend)).toEqual([`GET ${PATHS.state}`]);
    },
  );

  it('says there is not enough ada when the wallet lists no UTxO', async () => {
    const { backend, controller } = await armed({ list: [] });
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('notEnoughAda');
    expect(methods(backend)).not.toContain(`POST ${PATHS.prepare}`);
  });

  it('is disabled once a hash is set', async () => {
    const { controller } = await armed();
    expect(controller.snapshot.canPay).toBe(true);
    controller.setValue(hash(0x55));
    expect(controller.snapshot.canPay).toBe(false);
  });

  it('marks the intent live from prepare until it settles', async () => {
    const { controller } = await armed();
    const live = [];
    controller.subscribe((s) => live.push(s.intentLive));
    await controller.pay();
    expect(live).toContain(true);
    expect(controller.snapshot.intentLive).toBe(true);
  });

  it('reports expiry and allows a new attempt', async () => {
    const { backend, controller, onSettled } = await armed();
    await controller.pay();
    backend.state.intent = { ...backend.state.intent, state: 'expired' };
    await vi.waitFor(() =>
      expect(onSettled).toHaveBeenCalledWith({ state: 'expired', txId: TX_ID }),
    );
    expect(controller.snapshot.message?.key).toBe('expired');
    expect(controller.snapshot.canPay).toBe(true);
    expect(controller.snapshot.value).toBe('');
  });
});

describe('the hash field while the transaction settles', () => {
  /** @param {ReturnType<typeof createBackend>} backend @param {string} state */
  const setIntent = (backend, state) => {
    backend.state.intent = { ...backend.state.intent, state };
  };

  it('is empty while prepare and signing are under way', async () => {
    const { fake, controller } = await armed();
    /** @type {string[]} */
    const seen = [];
    controller.subscribe((s) => seen.push(s.value));
    fake.api.signTx.mockImplementation(async () => {
      seen.push(`signing:${controller.snapshot.value}`);
      return WITNESS_SET;
    });
    await controller.pay();
    expect(seen).toContain('signing:');
    expect(seen.filter((v) => v !== '' && v !== 'signing:')).toEqual([]);
    expect(controller.snapshot.intent?.state).toBe('submitting');
    expect(controller.snapshot.value).toBe('');
  });

  it('is filled on submitted, kept on on_chain, and unchanged on confirmed', async () => {
    const { backend, controller, onSettled } = await armed();
    await controller.pay();
    setIntent(backend, 'submitted');
    await vi.waitFor(() => expect(controller.snapshot.value).toBe(TX_ID));
    expect(onSettled).not.toHaveBeenCalled();
    setIntent(backend, 'on_chain');
    await vi.waitFor(() => expect(controller.snapshot.intent?.state).toBe('on_chain'));
    expect(controller.snapshot.value).toBe(TX_ID);
    setIntent(backend, 'confirmed');
    await vi.waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(controller.snapshot.value).toBe(TX_ID);
    expect(onSettled).toHaveBeenCalledWith({ state: 'confirmed', txHash: TX_ID });
  });

  it('is cleared on expired when it still holds the intent id', async () => {
    const { backend, controller, onSettled } = await armed();
    await controller.pay();
    setIntent(backend, 'submitted');
    await vi.waitFor(() => expect(controller.snapshot.value).toBe(TX_ID));
    setIntent(backend, 'expired');
    await vi.waitFor(() =>
      expect(onSettled).toHaveBeenCalledWith({ state: 'expired', txId: TX_ID }),
    );
    expect(controller.snapshot.value).toBe('');
  });

  it('is kept on expired when the value has since changed', async () => {
    const { backend, controller, onSettled } = await armed();
    await controller.pay();
    setIntent(backend, 'submitted');
    await vi.waitFor(() => expect(controller.snapshot.value).toBe(TX_ID));
    controller.setValue(hash(0x55));
    setIntent(backend, 'expired');
    await vi.waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(controller.snapshot.value).toBe(hash(0x55));
  });

  it('is not written again for the same intent after the user changes it', async () => {
    const { backend, controller } = await armed();
    await controller.pay();
    setIntent(backend, 'submitted');
    await vi.waitFor(() => expect(controller.snapshot.value).toBe(TX_ID));
    controller.setValue('');
    const readsBefore = backend.calls.length;
    await vi.waitFor(() => expect(backend.calls.length).toBeGreaterThan(readsBefore));
    await flush();
    expect(controller.snapshot.intent?.state).toBe('submitted');
    expect(controller.snapshot.value).toBe('');
    setIntent(backend, 'on_chain');
    await vi.waitFor(() => expect(controller.snapshot.intent?.state).toBe('on_chain'));
    expect(controller.snapshot.value).toBe('');
  });
});

describe('refusals', () => {
  it.each([
    ['prepare', 409, REFUSAL_CODES.DEPOSIT_UNAVAILABLE, 'cannotStart'],
    ['prepare', 503, REFUSAL_CODES.INSTANCE_ID_NOT_SET, 'cannotStart'],
    ['prepare', 409, REFUSAL_CODES.OUTSIDE_WINDOW, 'cannotStart'],
    ['prepare', 403, REFUSAL_CODES.SESSION_TYPE_UNSUPPORTED, 'sessionUnsupported'],
    ['prepare', 422, REFUSAL_CODES.NO_ELIGIBLE_INPUTS, 'notEnoughAda'],
    ['prepare', 422, REFUSAL_CODES.INSUFFICIENT_FUNDS, 'notEnoughAda'],
    ['prepare', 503, REFUSAL_CODES.PROVIDER_UNAVAILABLE, 'providerUnavailable'],
    ['prepare', 503, undefined, 'providerUnavailable'],
    ['prepare', 400, 'SOMETHING_ELSE', 'cannotStart'],
    ['witness', 409, REFUSAL_CODES.VALIDITY_TOO_SHORT, 'validityTooShort'],
    ['witness', 422, REFUSAL_CODES.STAKE_KEY_NOT_SIGNED, 'walletUnsupported'],
    ['witness', 422, REFUSAL_CODES.WITNESS_MISSING, 'walletUnsupported'],
    ['witness', 503, REFUSAL_CODES.PROVIDER_UNAVAILABLE, 'providerUnavailable'],
  ])('%s refused with %i %s shows %s', async (phase, status, code, key) => {
    const { backend, controller } = await armed();
    backend.refuse[phase] = { status, code };
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe(key);
    expect(controller.snapshot.phase).toBe('ready');
    expect(controller.snapshot.intentLive).toBe(false);
  });

  it('leaves the voiding to the backend on STAKE_KEY_NOT_SIGNED and offers the hash option', async () => {
    const { backend, controller } = await armed();
    backend.refuse.witness = { status: 422, code: REFUSAL_CODES.STAKE_KEY_NOT_SIGNED };
    await controller.pay();
    expect(methods(backend).some((m) => m.startsWith('DELETE'))).toBe(false);
    expect(controller.snapshot.message?.offerHash).toBe(true);
  });

  it('cancels the prepared intent after a missing payment key witness', async () => {
    const { backend, controller } = await armed();
    backend.refuse.witness = { status: 422, code: REFUSAL_CODES.WITNESS_MISSING };
    await controller.pay();
    expect(methods(backend)).toContain(`DELETE ${PATHS.prepare}/intent-1`);
  });

  it('shows the current acknowledgement unticked when it is out of date', async () => {
    const { backend, controller } = await armed();
    backend.refuse.prepare = { status: 409, code: REFUSAL_CODES.ACKNOWLEDGEMENT_OUTDATED };
    backend.state.acknowledgement = { ...ACK, text: 'New text.', version: 'v2', hash: 'h2' };
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('acknowledgementOutdated');
    expect(controller.snapshot.deposit?.acknowledgement?.version).toBe('v2');
    expect(controller.snapshot.acknowledged).toBe(false);
    expect(controller.snapshot.canPay).toBe(false);
    controller.setAcknowledged(true);
    expect(controller.snapshot.message).toBeNull();
    await controller.pay();
    const prepares = backend.calls.filter((c) => c.method === 'POST' && c.path === PATHS.prepare);
    expect(prepares.at(-1)?.body.acknowledgement).toEqual({ version: 'v2', hash: 'h2' });
  });

  it('does not stay busy when the state cannot be read after a refusal', async () => {
    const { backend, controller } = await armed();
    backend.refuse.prepare = { status: 409, code: REFUSAL_CODES.ACKNOWLEDGEMENT_OUTDATED };
    backend.refuse.state = { status: 503, code: REFUSAL_CODES.PROVIDER_UNAVAILABLE };
    await controller.pay();
    expect(controller.snapshot.phase).toBe('ready');
    expect(controller.snapshot.acknowledged).toBe(false);
    expect(controller.snapshot.message?.key).toBe('acknowledgementOutdated');
  });

  it('resumes the live intent on LIVE_INTENT_EXISTS without a message', async () => {
    const { backend, controller } = await armed();
    backend.refuse.prepare = { status: 409, code: REFUSAL_CODES.LIVE_INTENT_EXISTS };
    backend.state.intent = { id: 'intent-9', state: 'submitted', txId: TX_ID };
    await controller.pay();
    expect(controller.snapshot.phase).toBe('settling');
    expect(controller.snapshot.intent?.id).toBe('intent-9');
    expect(controller.snapshot.message).toBeNull();
  });

  it('reports a request that does not reach the server', async () => {
    const { backend, controller } = await armed();
    backend.request.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('requestFailed');
  });
});

describe('package rules at run time', () => {
  it('makes every request through request and writes nothing to browser storage', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const xhrOpen = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const cookie = vi.spyOn(document, 'cookie', 'set');
    const idbOpen = globalThis.indexedDB ? vi.spyOn(globalThis.indexedDB, 'open') : null;
    localStorage.clear();
    sessionStorage.clear();

    try {
      const { backend, fake, controller } = await armed();
      fake.api.signTx.mockRejectedValueOnce({ code: 2, info: 'declined' });
      await controller.pay();
      await controller.pay();
      backend.state.intent = { ...backend.state.intent, state: 'confirmed' };
      await vi.waitFor(() => expect(controller.snapshot.value).toBe(TX_ID));
      controller.destroy();

      expect(backend.request).toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(xhrOpen).not.toHaveBeenCalled();
      expect(setItem).not.toHaveBeenCalled();
      expect(cookie).not.toHaveBeenCalled();
      if (idbOpen) expect(idbOpen).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
      expect(document.cookie).toBe('');
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('keeps nothing across a reload: a new controller reads the state again', async () => {
    const backend = createBackend();
    install('fake', createFakeWallet().wallet);
    const first = start(backend);
    await ready(first);
    first.setAcknowledged(true);
    first.destroy();
    const second = start(backend);
    await ready(second);
    expect(second.snapshot.acknowledged).toBe(false);
    expect(methods(backend)).toEqual([`GET ${PATHS.state}`, `GET ${PATHS.state}`]);
  });
});

describe('the preferred wallet', () => {
  /** @param {{ preferredWallet?: string }} live Read on use, as a component's props are. */
  function startLive(live) {
    const controller = createDepositController({
      request: createBackend().request,
      urlFor,
      networkId: 0,
      stakeAddress: STAKE_ADDRESS,
      pollInterval: 5,
      get preferredWallet() {
        return live.preferredWallet;
      },
    });
    controllers.push(controller);
    controller.start();
    return controller;
  }

  /** @param {string[]} keys */
  const installAll = (keys) => {
    for (const key of keys) install(key, createFakeWallet({ name: key }).wallet);
  };

  it('selects the preferred wallet among several', async () => {
    installAll(['a', 'b', 'c']);
    const controller = start(createBackend(), { preferredWallet: 'b' });
    await ready(controller);
    expect(controller.snapshot.wallet).toBe('b');
  });

  it('falls back to the only wallet when the preferred one is not installed', async () => {
    installAll(['a']);
    const controller = start(createBackend(), { preferredWallet: 'zzz' });
    await ready(controller);
    expect(controller.snapshot.wallet).toBe('a');
  });

  it('selects nothing among several when the preferred one is not installed', async () => {
    installAll(['a', 'b']);
    const controller = start(createBackend(), { preferredWallet: 'zzz' });
    await ready(controller);
    expect(controller.snapshot.wallet).toBeNull();
  });

  it('keeps an explicit choice over a later list update and a changed preference', async () => {
    installAll(['a', 'b']);
    /** @type {{ preferredWallet?: string }} */
    const live = { preferredWallet: 'a' };
    const controller = startLive(live);
    await ready(controller);
    expect(controller.snapshot.wallet).toBe('a');
    controller.selectWallet('b');
    live.preferredWallet = 'a';
    controller.refresh();
    expect(controller.snapshot.wallet).toBe('b');
    install('c', createFakeWallet({ name: 'c' }).wallet);
    await vi.waitFor(() => expect(controller.snapshot.wallets.length).toBe(3));
    expect(controller.snapshot.wallet).toBe('b');
  });

  it('keeps a wallet selected on its own while it is listed, when a second wallet appears', async () => {
    installAll(['a']);
    const controller = start(createBackend(), { preferredWallet: 'zzz' });
    await ready(controller);
    expect(controller.snapshot.wallet).toBe('a');
    install('b', createFakeWallet({ name: 'b' }).wallet);
    await vi.waitFor(() => expect(controller.snapshot.wallets.length).toBe(2));
    expect(controller.snapshot.wallet).toBe('a');
  });

  it('applies a changed preference on refresh when nothing was chosen', async () => {
    installAll(['a', 'b']);
    /** @type {{ preferredWallet?: string }} */
    const live = {};
    const controller = startLive(live);
    await ready(controller);
    expect(controller.snapshot.wallet).toBeNull();
    live.preferredWallet = 'b';
    controller.refresh();
    expect(controller.snapshot.wallet).toBe('b');
  });

  describe('while a payment is in progress', () => {
    /** @param {{ preferredWallet?: string }} live */
    async function paying(live) {
      const first = createFakeWallet({ name: 'a' });
      first.api.signTx.mockImplementation(() => new Promise(() => {}));
      install('a', first.wallet);
      install('b', createFakeWallet({ name: 'b' }).wallet);
      const controller = startLive(live);
      await ready(controller);
      expect(controller.snapshot.wallet).toBe('a');
      controller.setAcknowledged(true);
      void controller.pay();
      await vi.waitFor(() => expect(first.api.signTx).toHaveBeenCalled());
      expect(controller.snapshot.phase).toBe('busy');
      return controller;
    }

    it('keeps the wallet when the preference changes', async () => {
      /** @type {{ preferredWallet?: string }} */
      const live = { preferredWallet: 'a' };
      const controller = await paying(live);
      live.preferredWallet = 'b';
      controller.refresh();
      expect(controller.snapshot.wallet).toBe('a');
    });

    it('keeps the wallet when another wallet appears', async () => {
      /** @type {{ preferredWallet?: string }} */
      const live = { preferredWallet: 'a' };
      const controller = await paying(live);
      live.preferredWallet = 'c';
      install('c', createFakeWallet({ name: 'c' }).wallet);
      await vi.waitFor(() => expect(controller.snapshot.wallets.length).toBe(3));
      expect(controller.snapshot.wallet).toBe('a');
    });
  });

  it('still refuses a preferred wallet that does not hold the stake key', async () => {
    const backend = createBackend();
    install('a', createFakeWallet({ rewardAddresses: [OTHER_REWARD_HEX] }).wallet);
    install('b', createFakeWallet().wallet);
    const controller = start(backend, { preferredWallet: 'a' });
    await ready(controller);
    controller.setAcknowledged(true);
    await controller.pay();
    expect(controller.snapshot.message?.key).toBe('notProposerWallet');
  });
});
