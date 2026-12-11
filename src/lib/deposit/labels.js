const english = {
  walletLegend: 'Pay with a Cardano wallet',
  hashLegend: 'Enter a transaction hash',
  chooseWallet: 'Choose a wallet',
  changeWallet: 'Change wallet',
  walletPickerTitle: 'Choose a wallet',
  closePicker: 'Close',
  selectedWallet: 'Wallet: {name}',
  walletSelected: '{name} (selected)',
  pay: 'Pay the deposit',
  cancel: 'Cancel the prepared transaction',
  retryLoad: 'Try again',

  requirementHeading: 'Deposit required',
  treasuryDonation: 'Treasury donation: {ada} ada',
  depositPayment: 'Payment of {ada} ada to {address}',
  txId: 'Transaction id',
  compareInWallet:
    'Check that your wallet shows this transaction id and these amounts before you sign.',
  intentState: 'Transaction status: {state}',
  retryIn: 'If this transaction does not land, a new attempt is possible in about {minutes} min.',
  retrySoon: 'If this transaction does not land, a new attempt will be possible shortly.',
  hashSet: 'A transaction hash is set. Clear it to pay with a wallet.',
  hashLocked: 'The hash cannot be changed while a wallet transaction is in progress.',

  confirmedDepositsHeading: 'Confirmed deposits not yet used by a published proposal',
  useDeposit: 'Use {txHash}',
  depositInUse: '{txHash} (in use)',

  hashInput: 'Deposit transaction hash',
  depositCode: 'Deposit code',
  invalidBefore: 'First slot of the deposit window',
  invalidHereafter: 'Last slot of the deposit window',
  hashHelp:
    'A deposit made another way counts only if the deposit code is the last line of its transaction message and the transaction is in a block from slot {invalidBefore} to slot {invalidHereafter}, both included.',

  loading: 'Reading the deposit state.',
  connecting: 'Connecting to the wallet.',
  checking: "Checking the wallet's network and stake key.",
  listing: "Reading the wallet's UTxOs.",
  preparing: 'Preparing the transaction.',
  signing: 'Waiting for your signature in the wallet.',
  witnessing: 'Sending your signature.',
  cancelling: 'Cancelling the prepared transaction.',
  prepared: 'A deposit transaction is prepared and not yet signed.',

  state_submitting: 'being submitted',
  state_submitted: 'submitted, waiting for a block',
  state_on_chain: 'in a block, waiting for confirmations',

  confirmed: 'The deposit is confirmed.',
  expired: 'The deposit transaction did not land on chain. You can start again.',
  declined: 'The request was declined in the wallet. Nothing was sent. You can try again.',
  walletUnsupported:
    'This wallet could not sign this transaction, so it does not support this deposit. Enter the hash of a deposit transaction made another way instead.',
  walletUnreadable:
    'This wallet did not list its funds in the standard form, so it does not support this deposit. Enter the hash of a deposit transaction made another way instead.',
  walletError: 'The wallet reported an error. Nothing was sent. You can try again.',
  wrongNetwork:
    'The wallet is on a different network from this site. Switch the wallet to the right network and try again.',
  notProposerWallet:
    'This wallet does not hold the stake key you signed in with. Use the wallet you signed in with.',
  notEnoughAda:
    'There is not enough ada under the stake key you signed in with to pay this deposit.',
  providerUnavailable: 'The chain provider is unavailable. Nothing was sent. Try again.',
  validityTooShort: 'Too little time was left to submit the transaction. Start again.',
  acknowledgementOutdated: 'The acknowledgement has changed. Read it and tick the box again.',
  cannotStart: 'A deposit cannot be started now.',
  requestFailed: 'The server could not be reached. Nothing was sent. Try again.',
  sessionUnsupported:
    'Your type of sign-in cannot pay a deposit with a wallet. Enter a transaction hash instead.',
  noWallet: 'No Cardano wallet was found in this browser. Enter a transaction hash instead.',
  notConfigured: 'Paying with a wallet is not available on this page.',
};

/** @typedef {{ [K in keyof typeof english]: string }} DepositLabels */

/**
 * English defaults for every string the deposit components show. A host passes `labels` with
 * any subset of these keys to replace them. `{name}` placeholders are filled in when shown.
 * The acknowledgement text and its checkbox label are not here: they come from the backend.
 *
 * @type {Readonly<DepositLabels>}
 */
export const defaultLabels = Object.freeze(english);
