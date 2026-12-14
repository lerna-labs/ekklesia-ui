import { findWallet } from './discover.js';
import { isPaginateError, normalizeWalletError } from './errors.js';

/** Page size `getUtxos` asks the wallet for. */
export const UTXO_PAGE_LIMIT = 50;

/** Upper bound on pages read, so a wallet that never signals an end cannot hold the flow. */
const MAX_PAGES = 100;

/**
 * @typedef {object} ConnectedWallet
 * @property {() => Promise<number>} getNetworkId
 * @property {() => Promise<string[]>} getRewardAddresses
 * @property {() => Promise<string[]>} getUtxos Every UTxO the wallet lists, as hex, page by page.
 * @property {(tx: string, partialSign?: boolean) => Promise<string>} signTx
 * @property {(tx: string) => Promise<string>} submitTx
 */

/** Thrown by `connectWallet` when the wallet is on another network than the one expected. */
export class WrongNetworkError extends Error {
  /**
   * @param {number} expected
   * @param {unknown} actual
   */
  constructor(expected, actual) {
    super(`The wallet reports network ${String(actual)}; ${expected} was expected.`);
    this.name = 'WrongNetworkError';
    this.expected = expected;
    this.actual = actual;
  }
}

/** Thrown by `connectWallet` when no wallet is registered under the key. */
export class WalletNotFoundError extends Error {
  /** @param {string} key */
  constructor(key) {
    super(`No wallet is registered under "${key}".`);
    this.name = 'WalletNotFoundError';
    this.key = key;
  }
}

/**
 * Reads every page of `api.getUtxos` (CIP-0030, sections `api.getUtxos` and Paginate). Paging
 * stops on any end signal: `null`, an empty page, a page shorter than the limit, or a
 * `PaginateError` (section Error Types). It also stops when a page is longer than the limit or
 * repeats only UTxOs already read, which is what a wallet that ignores `paginate` returns.
 *
 * @param {any} api
 * @returns {Promise<string[]>}
 */
async function readAllUtxos(api) {
  /** @type {string[]} */
  const all = [];
  const seen = new Set();
  let limit = UTXO_PAGE_LIMIT;
  let page = 0;

  while (page < MAX_PAGES) {
    let batch;
    try {
      batch = await api.getUtxos(undefined, { page, limit });
    } catch (error) {
      if (!isPaginateError(error)) throw error;
      const { maxSize = 0 } = normalizeWalletError(error);
      if (page === 0 && maxSize > 0 && maxSize < limit) {
        limit = maxSize;
        continue;
      }
      break;
    }
    if (!Array.isArray(batch) || batch.length === 0) break;

    let fresh = 0;
    for (const utxo of batch) {
      if (typeof utxo === 'string' && !seen.has(utxo)) {
        seen.add(utxo);
        all.push(utxo);
        fresh += 1;
      }
    }
    if (batch.length !== limit || fresh === 0) break;
    page += 1;
  }
  return all;
}

/**
 * Connects to the wallet registered under `key`. It calls `enable()` with no extensions, checks
 * that `getNetworkId` equals `networkId` (0 for a test network and 1 for mainnet, CIP-0030,
 * section `api.getNetworkId`), and returns a frozen object exposing only the five methods the
 * deposit needs.
 *
 * @param {string} key
 * @param {{ networkId: number, root?: any }} options
 * @returns {Promise<Readonly<ConnectedWallet>>}
 */
export async function connectWallet(
  key,
  { networkId, root = globalThis } = /** @type {any} */ ({}),
) {
  if (!Number.isInteger(networkId)) {
    throw new TypeError('connectWallet needs networkId as an integer.');
  }
  const wallet = findWallet(key, root);
  if (!wallet) throw new WalletNotFoundError(key);

  // CIP-0030, section cardano.{walletName}.enable: no extension is requested.
  const api = await wallet.enable();

  const actual = await api.getNetworkId();
  if (Number(actual) !== networkId) throw new WrongNetworkError(networkId, actual);

  return Object.freeze({
    getNetworkId: () => api.getNetworkId(),
    getRewardAddresses: () => api.getRewardAddresses(),
    getUtxos: () => readAllUtxos(api),
    signTx: (/** @type {string} */ tx, partialSign = false) => api.signTx(tx, partialSign === true),
    submitTx: (/** @type {string} */ tx) => api.submitTx(tx),
  });
}
