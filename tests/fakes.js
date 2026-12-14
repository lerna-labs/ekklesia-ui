import { vi } from 'vitest';

/** CIP-0019 test vector: reward address, key hash, testnet. */
export const STAKE_ADDRESS = 'stake_test1uqehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gssrtvn';
export const STAKE_ADDRESS_HEX = 'e0337b62cfff6403a06a3acbc34f8c46003c69fe79a3628cefa9c47251';
export const OTHER_REWARD_HEX = `e0${'11'.repeat(28)}`;

/** @param {number} n */
export function hash(n) {
  return n.toString(16).padStart(2, '0').repeat(32);
}

/** @param {number} index */
function encodeUint(index) {
  if (index <= 0x17) return index.toString(16).padStart(2, '0');
  if (index <= 0xff) return `18${index.toString(16).padStart(2, '0')}`;
  if (index <= 0xffff) return `19${index.toString(16).padStart(4, '0')}`;
  return `1a${index.toString(16).padStart(8, '0')}`;
}

/**
 * A CIP-0030 TransactionUnspentOutput: [[txhash, index], [address, coin]].
 *
 * @param {string} txHash
 * @param {number} index
 */
export function utxo(txHash, index) {
  return `82825820${txHash}${encodeUint(index)}82581d60${'ab'.repeat(28)}1a000f4240`;
}

/** @param {number} count */
export function utxos(count) {
  return Array.from({ length: count }, (_, i) => utxo(hash(0x40 + (i % 100)), i));
}

/**
 * Pages a list as a CIP-0030 wallet does for `getUtxos(undefined, { page, limit })`.
 *
 * @param {string[]} list
 * @param {{ page: number, limit: number } | undefined} paginate
 */
export function page(list, paginate) {
  if (!paginate) return list;
  return list.slice(paginate.page * paginate.limit, (paginate.page + 1) * paginate.limit);
}

export const WITNESS_SET = 'a10081825820' + 'cd'.repeat(32) + '5840' + 'ef'.repeat(64);
export const WHOLE_TX = '84a400' + '22'.repeat(48) + 'a100' + '33'.repeat(40) + 'f5f6';

/**
 * A fake CIP-0030 wallet. Each API method is a `vi.fn` whose implementation a test can replace.
 *
 * @param {{ name?: string, networkId?: number, rewardAddresses?: string[], list?: string[] }} [options]
 */
export function createFakeWallet({
  name = 'Fake wallet',
  networkId = 0,
  rewardAddresses = [STAKE_ADDRESS_HEX],
  list = utxos(3),
} = {}) {
  const api = {
    getNetworkId: vi.fn(async () => networkId),
    getRewardAddresses: vi.fn(async () => rewardAddresses),
    getUtxos: vi.fn(
      async (
        /** @type {unknown} */ _amount,
        /** @type {{ page: number, limit: number } | undefined} */ paginate,
      ) => page(list, paginate),
    ),
    signTx: vi.fn(async () => WITNESS_SET),
    submitTx: vi.fn(async () => hash(0x99)),
    getBalance: vi.fn(async () => '00'),
    signData: vi.fn(),
  };
  const wallet = {
    name,
    icon: 'data:image/svg+xml;base64,PHN2Zy8+',
    apiVersion: '1',
    supportedExtensions: [],
    enable: vi.fn(async () => api),
    isEnabled: vi.fn(async () => true),
  };
  return { wallet, api };
}

/**
 * @param {string} key
 * @param {object} wallet
 */
export function install(key, wallet) {
  /** @type {any} */ (globalThis).cardano ??= {};
  /** @type {any} */ (globalThis).cardano[key] = wallet;
}

export function uninstallAll() {
  delete (/** @type {any} */ (globalThis).cardano);
}

export const ACK = Object.freeze({
  text: 'Acknowledgement text as the backend rendered it.\nSecond line.',
  label: 'Checkbox label as the backend gave it',
  version: 'v1',
  hash: 'ack-hash-1',
});

export const PATHS = Object.freeze({
  state: '/api/v0/votes/vote-1/deposit',
  prepare: '/api/v0/votes/vote-1/deposit/intents',
});

/** @type {import('../src/lib/deposit/controller.js').UrlFor} */
export const urlFor = (phase, ctx) => {
  if (phase === 'state') return PATHS.state;
  if (phase === 'prepare') return PATHS.prepare;
  if (phase === 'witness') return `${PATHS.prepare}/${ctx.intentId}/witness`;
  return `${PATHS.prepare}/${ctx.intentId}`;
};

export const TX_ID = hash(0x77);
export const UNSIGNED_TX = '84a5' + '00'.repeat(40);
export const SIGNED_TX = '84a5' + '11'.repeat(40);

/**
 * A stubbed backend that follows the deposit routes: `state`, `prepare`, `witness`, `cancel`.
 * `refuse.<phase>` makes the next call of that phase answer with a refusal.
 */
export function createBackend() {
  /** @type {any} */
  const state = {
    requirement: { treasuryDonation: '1000000000', depositAddress: null, depositAmount: null },
    depositCode: 'c0de'.repeat(16),
    invalidBefore: 141264000,
    invalidHereafter: 141868800,
    invalidBeforeTime: '2026-12-11T00:00:00Z',
    invalidHereafterTime: '2026-12-18T00:00:00Z',
    acknowledgement: { ...ACK },
    cosignerKeyHash: 'aa'.repeat(28),
    walletPath: { available: true },
    intent: null,
    confirmedDeposits: [],
  };
  /** @type {Record<string, { status: number, code?: string } | undefined>} */
  const refuse = {};
  /** @type {Array<{ path: string, method: string, body?: any }>} */
  const calls = [];
  const validityEndTime = '2026-12-11T20:30:00.000Z';

  /**
   * @param {number} status
   * @param {string} [code]
   */
  const refusal = (status, code) => ({
    ok: false,
    status,
    data: code ? { code, message: code } : null,
  });
  /** @param {any} data */
  const ok = (data) => ({ ok: true, status: 200, data });

  const request = vi.fn(async (/** @type {string} */ path, /** @type {any} */ init) => {
    calls.push({ path, method: init.method, ...(init.body ? { body: init.body } : {}) });
    const phase =
      init.method === 'GET'
        ? 'state'
        : init.method === 'DELETE'
          ? 'cancel'
          : path.endsWith('/witness')
            ? 'witness'
            : 'prepare';
    const refused = refuse[phase];
    if (refused) {
      refuse[phase] = undefined;
      const voids =
        refused.code === 'STAKE_KEY_NOT_SIGNED' || refused.code === 'VALIDITY_TOO_SHORT';
      if (phase === 'witness' && voids) state.intent = { ...state.intent, state: 'voided' };
      return refusal(refused.status, refused.code);
    }
    if (phase === 'state') return ok(structuredClone(state));
    if (phase === 'prepare') {
      state.intent = { id: 'intent-1', state: 'prepared', txId: TX_ID, validityEndTime };
      return ok({ intent: { ...state.intent }, tx: UNSIGNED_TX });
    }
    if (phase === 'witness') {
      state.intent = { ...state.intent, state: 'submitting' };
      return ok({ intent: { ...state.intent }, tx: SIGNED_TX });
    }
    if (state.intent?.state === 'prepared') {
      state.intent = { ...state.intent, state: 'voided' };
      return ok({ intent: { ...state.intent } });
    }
    return refusal(409, 'INTENT_NOT_PREPARED');
  });

  return { state, refuse, calls, request, validityEndTime };
}

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
