export { default as WalletDeposit } from './WalletDeposit.svelte';
export { default as DepositField } from './DepositField.svelte';
export {
  createDepositController,
  refusalMessage,
  REFUSAL_CODES,
  LIVE_INTENT_STATES,
  SIGNED_INTENT_STATES,
  MAX_UTXO_REFS,
  RETRY_MARGIN_MS,
} from './controller.js';
export { defaultLabels } from './labels.js';

/** @typedef {import('./controller.js').ControllerOptions} ControllerOptions */
/** @typedef {import('./controller.js').DepositController} DepositController */
/** @typedef {import('./controller.js').Snapshot} Snapshot */
/** @typedef {import('./controller.js').RequestFn} RequestFn */
/** @typedef {import('./controller.js').UrlFor} UrlFor */
/** @typedef {import('./labels.js').DepositLabels} DepositLabels */
