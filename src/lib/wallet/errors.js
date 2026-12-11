/**
 * Error codes defined by CIP-0030, section Error Types. The same numbers mean different things in
 * different error types, so a code is read together with the call that threw it.
 */
export const APIErrorCode = Object.freeze({
  InvalidRequest: -1,
  InternalError: -2,
  Refused: -3,
  AccountChange: -4,
});

export const TxSignErrorCode = Object.freeze({
  ProofGeneration: 1,
  UserDeclined: 2,
});

export const TxSendErrorCode = Object.freeze({
  Refused: 1,
  Failure: 2,
});

/**
 * @typedef {object} WalletError
 * @property {number | null} code The CIP-0030 error code, or null when the error carries none.
 * @property {string} info The wallet's explanation, or an empty string.
 * @property {number} [maxSize] Present only for a `PaginateError` (CIP-0030, PaginateError).
 */

const NESTED_KEYS = ['error', 'cause', 'data'];

/** @param {unknown} value */
function readCode(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

/** @param {unknown} value */
function isObject(value) {
  return value !== null && typeof value === 'object';
}

/** @param {unknown} value */
function isDomException(value) {
  return typeof DOMException !== 'undefined' && value instanceof DOMException;
}

/** @param {any} value */
function carriesCode(value) {
  return isObject(value) && !isDomException(value) && readCode(value.code) !== null;
}

/** @param {any} value */
function carriesMaxSize(value) {
  return isObject(value) && typeof value.maxSize === 'number' && Number.isFinite(value.maxSize);
}

/** @param {any} value */
function readInfo(value) {
  if (!isObject(value)) return typeof value === 'string' ? value : '';
  if (typeof value.info === 'string') return value.info;
  if (value.info !== undefined && value.info !== null) return String(value.info);
  if (typeof value.message === 'string') return value.message;
  return '';
}

/**
 * Reads `code` and `info` from whatever a wallet threw. CIP-0030 (section Error Types) specifies
 * plain `{ code, info }` objects and a `PaginateError` of `{ maxSize }`; wallets also throw `Error`
 * instances carrying those fields, nest them under `error`, `cause` or `data`, give the code as a
 * numeric string, put the explanation in `message`, or throw a bare string.
 *
 * @param {unknown} error
 * @returns {WalletError}
 */
export function normalizeWalletError(error) {
  /** @type {any} */
  let source = error;
  if (isObject(error) && !carriesCode(error) && !carriesMaxSize(error)) {
    for (const key of NESTED_KEYS) {
      /** @type {any} */
      const inner = /** @type {any} */ (error)[key];
      if (carriesCode(inner) || carriesMaxSize(inner)) {
        source = inner;
        break;
      }
    }
  }

  const code = carriesCode(source) ? readCode(source.code) : null;
  const info = readInfo(source) || readInfo(error);
  if (code === null && carriesMaxSize(source)) {
    return { code: null, info: info || `maxSize ${source.maxSize}`, maxSize: source.maxSize };
  }
  return { code, info };
}

/**
 * True when the error is a CIP-0030 `PaginateError` (section PaginateError).
 *
 * @param {unknown} error
 */
export function isPaginateError(error) {
  return normalizeWalletError(error).maxSize !== undefined;
}
