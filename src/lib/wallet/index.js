export { listWallets } from './discover.js';
export {
  connectWallet,
  WrongNetworkError,
  WalletNotFoundError,
  UTXO_PAGE_LIMIT,
} from './connect.js';
export {
  normalizeWalletError,
  isPaginateError,
  APIErrorCode,
  TxSignErrorCode,
  TxSendErrorCode,
} from './errors.js';
export { rewardAddressHex, includesRewardAddress } from './address.js';
export { readUtxoRef } from './utxo.js';

/** @typedef {import('./discover.js').WalletInfo} WalletInfo */
/** @typedef {import('./connect.js').ConnectedWallet} ConnectedWallet */
/** @typedef {import('./errors.js').WalletError} WalletError */
