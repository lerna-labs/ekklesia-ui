const english = {
  leadDonation: 'This ballot requires a treasury donation to submit your proposal.',
  leadPayment: 'This ballot requires a payment to submit your proposal.',
  leadBoth: 'This ballot requires a treasury donation and a payment to submit your proposal.',
  payWithWallet: 'Pay with a Cardano wallet',
  dialogTitle: 'Pay with a Cardano wallet',
  chooseWallet: 'Choose a wallet',
  closeDialog: 'Close',
  selectedWallet: 'Wallet: {name}',
  noWalletChosen: 'No wallet chosen',
  changeWallet: 'Change wallet',
  pay: 'Confirm and pay',
  cancel: 'Cancel the prepared transaction',
  retryLoad: 'Try again',

  donationAmount: 'Treasury donation',
  paymentAmount: 'Payment amount',
  paymentAddress: 'Payment address',
  amountAda: '{ada} ada',
  txId: 'Transaction id',
  compareInWallet:
    'Check that your wallet shows this transaction id and these amounts before you sign.',
  intentState: 'Transaction status: {state}',
  retryIn: 'If this transaction does not land, a new attempt is possible in about {minutes} min.',
  retrySoon: 'If this transaction does not land, a new attempt will be possible shortly.',
  hashSet: 'A transaction hash is set. Clear it to pay with a wallet.',
  hashLocked: 'The hash cannot be changed while a wallet transaction is in progress.',

  confirmedDepositsHeading: 'Confirmed payments not yet used by a published proposal',
  useConfirmedPayment: 'Use a confirmed payment',
  tagThisProposal: 'This proposal',
  tagInUse: 'In use',
  clearHash: 'Clear',
  clearTitle: 'Clear the transaction hash?',
  clearWarning:
    'Clearing removes this hash from the proposal. The proposal cannot be submitted until a transaction hash is entered again.',
  clearCancel: 'Cancel',
  clearConfirm: 'Clear the hash',

  hashInput: 'Transaction hash',
  depositCode: 'Message identifier',
  invalidBefore: 'Start of the payment window',
  invalidHereafter: 'End of the payment window',
  slot: '(slot {slot})',
  hashHelp:
    'A payment made another way counts only if the message identifier is the last line of its transaction message (CIP-20) and the transaction is in a block inside the window shown above.',

  loading: 'Reading the payment details.',
  connecting: 'Connecting to the wallet.',
  checking: "Checking the wallet's network and stake key.",
  listing: "Reading the wallet's UTxOs.",
  preparing: 'Preparing the transaction.',
  signing: 'Waiting for your signature in the wallet.',
  witnessing: 'Sending your signature.',
  cancelling: 'Cancelling the prepared transaction.',
  prepared: 'A transaction is prepared and not yet signed.',

  state_submitting: 'being submitted',
  state_submitted: 'submitted, waiting for a block',
  state_on_chain: 'in a block, waiting for confirmations',

  confirmed: 'The transaction is confirmed.',
  expired: 'The transaction did not land on chain. You can start again.',
  declined: 'The request was declined in the wallet. Nothing was sent. You can try again.',
  walletUnsupported:
    'This wallet could not sign this transaction, so it does not support this payment. Enter the hash of a payment transaction made another way instead.',
  walletUnreadable:
    'This wallet did not list its funds in the standard form, so it does not support this payment. Enter the hash of a payment transaction made another way instead.',
  walletError: 'The wallet reported an error. Nothing was sent. You can try again.',
  wrongNetwork:
    'The wallet is on a different network from this site. Switch the wallet to the right network and try again.',
  notProposerWallet:
    'This wallet does not hold the stake key you signed in with. Use the wallet you signed in with.',
  notEnoughAda:
    'There is not enough ada under the stake key you signed in with to make this payment.',
  providerUnavailable: 'The chain provider is unavailable. Nothing was sent. Try again.',
  validityTooShort: 'Too little time was left to submit the transaction. Start again.',
  acknowledgementOutdated: 'The acknowledgement has changed. Read it and tick the box again.',
  cannotStart: 'A payment cannot be started now.',
  requestFailed: 'The server could not be reached. Nothing was sent. Try again.',
  sessionUnsupported:
    'Your type of sign-in cannot make a payment with a wallet. Enter a transaction hash instead.',
  noWallet: 'No Cardano wallet was found in this browser. Enter a transaction hash instead.',
  notConfigured: 'Paying with a wallet is not available on this page.',
};

/** @typedef {{ [K in keyof typeof english]: string }} DepositLabels */

/**
 * English defaults for every string the payment components show. A host passes `labels` with
 * any subset of these keys to replace them. `{name}` placeholders are filled in when shown.
 * The acknowledgement text and its checkbox label are not here: they come from the backend.
 *
 * @type {Readonly<DepositLabels>}
 */
export const defaultLabels = Object.freeze(english);
