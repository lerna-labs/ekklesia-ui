/**
 * @typedef {object} WalletInfo
 * @property {string} key The wallet's key under `window.cardano`.
 * @property {string} name The name the wallet registered.
 * @property {string | null} icon The wallet's icon when it is a `data:image/` or `https:` URI.
 */

/**
 * @typedef {object} WalletList
 * @property {WalletInfo[]} wallets The wallets found so far.
 * @property {() => void} stop Stops polling. Safe to call more than once.
 */

/**
 * A registration is a wallet when it has three of the six members CIP-0030 requires (section
 * Initial API): an `enable` and an `isEnabled` function and a non-empty `name`. `apiVersion`,
 * `supportedExtensions` and `icon` are not checked, and the key it sits under is not consulted.
 *
 * @param {any} candidate
 */
function isWallet(candidate) {
  return (
    candidate !== null &&
    typeof candidate === 'object' &&
    typeof candidate.enable === 'function' &&
    typeof candidate.isEnabled === 'function' &&
    typeof candidate.name === 'string' &&
    candidate.name.trim() !== ''
  );
}

/** @param {unknown} icon */
function safeIcon(icon) {
  if (typeof icon !== 'string') return null;
  return /^(data:image\/|https:)/i.test(icon) ? icon : null;
}

/**
 * @param {any} root
 * @returns {WalletInfo[]}
 */
function scan(root) {
  /** @type {WalletInfo[]} */
  const found = [];
  const seen = new Set();
  let cardano;
  try {
    cardano = root?.cardano;
  } catch {
    return found;
  }
  if (cardano === null || typeof cardano !== 'object') return found;

  for (const key of Object.keys(cardano)) {
    let candidate;
    try {
      candidate = cardano[key];
      if (!isWallet(candidate) || seen.has(candidate)) continue;
      seen.add(candidate);
      found.push({ key, name: candidate.name.trim(), icon: safeIcon(candidate.icon) });
    } catch {
      // A registration whose getters throw is not a usable wallet.
    }
  }
  return found;
}

/**
 * @param {WalletInfo[]} a
 * @param {WalletInfo[]} b
 */
function sameList(a, b) {
  return a.length === b.length && a.every((wallet, i) => wallet.key === b[i].key);
}

/** @param {any} root */
function pageLoaded(root) {
  const state = root?.document?.readyState;
  return state === undefined || state === 'complete';
}

/**
 * Lists the CIP-0030 wallets registered under `window.cardano`. With `onChange`, it reports the
 * current list at once and then polls, so a wallet that registers after the page has loaded
 * still appears; polling ends `settle` milliseconds after the page has loaded, or on `stop()`.
 *
 * @param {(wallets: WalletInfo[]) => void} [onChange]
 * @param {{ root?: any, interval?: number, settle?: number }} [options]
 * @returns {WalletList}
 */
export function listWallets(onChange, { root = globalThis, interval = 500, settle = 10_000 } = {}) {
  let wallets = scan(root);
  if (typeof onChange !== 'function') {
    return { wallets, stop() {} };
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** @type {number | null} */
  let deadline = null;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const tick = () => {
    timer = null;
    if (stopped) return;
    const next = scan(root);
    if (!sameList(next, wallets)) {
      wallets = next;
      onChange(wallets);
    }
    if (deadline === null && pageLoaded(root)) deadline = Date.now() + settle;
    if (deadline !== null && Date.now() >= deadline) {
      stop();
      return;
    }
    timer = setTimeout(tick, interval);
  };

  onChange(wallets);
  timer = setTimeout(tick, interval);

  return {
    get wallets() {
      return wallets;
    },
    stop,
  };
}

/**
 * Returns the registration under `key` when it has a wallet's shape.
 *
 * @param {string} key
 * @param {any} [root]
 */
export function findWallet(key, root = globalThis) {
  try {
    const candidate = root?.cardano?.[key];
    return isWallet(candidate) ? candidate : null;
  } catch {
    return null;
  }
}
