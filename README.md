# @lerna-labs/ekklesia-ui

Shared Svelte components and theme for the Ekklesia platform, used by the voter frontend and the operator console.

## Install

```sh
npm install @lerna-labs/ekklesia-ui
```

The package requires Node 22 or later and Svelte 5.20 or later.

## Theme

`@lerna-labs/ekklesia-ui/theme.css` defines the shared design tokens with Tailwind CSS 4 `@theme`: the color variables in oklch for light and dark mode, the `--color-*` mappings and the radius scale. The host app must use Tailwind CSS 4.1 or later. A host on Tailwind CSS 3 cannot use the theme or the package's components until it moves to Tailwind CSS 4.

In the host app's main stylesheet, import Tailwind first, then the theme, and register the package as a source so Tailwind generates the classes its components use:

```css
@import 'tailwindcss';
@import '@lerna-labs/ekklesia-ui/theme.css';
@source '../node_modules/@lerna-labs/ekklesia-ui/dist';
```

Adjust the `@source` path to be relative to the stylesheet. The theme does not import Tailwind itself. Token values the host declares after the theme import override the package's.

## Subpath exports

- `@lerna-labs/ekklesia-ui/theme.css`: the shared theme stylesheet.
- `@lerna-labs/ekklesia-ui/wallet`: a CIP-30 wallet module in plain JavaScript, with no Svelte.
- `@lerna-labs/ekklesia-ui/deposit`: the wallet payment components and their headless controller.

## Wallet module

```js
import { listWallets, connectWallet, normalizeWalletError } from '@lerna-labs/ekklesia-ui/wallet';
```

- `listWallets(onChange, { interval, settle })` finds wallets under `window.cardano` by the shape of their registration (an `enable` and an `isEnabled` function and a `name`), not by key, and lists a wallet registered under two keys once. It returns `{ wallets, stop }`, where each wallet is `{ key, name, icon }` and `icon` is null unless it is a `data:image/` or `https:` URI. With `onChange`, it reports the list at once and polls every `interval` milliseconds (500 by default) until `settle` milliseconds (10,000 by default) after the page has loaded, or until `stop()`, so a wallet that registers late still appears. Both arguments are optional.
- `connectWallet(key, { networkId })` calls `enable()` with no extensions, throws `WrongNetworkError` when `getNetworkId()` does not equal `networkId`, and returns a frozen object with only `getNetworkId`, `getRewardAddresses`, `getUtxos`, `signTx` and `submitTx`. Its `getUtxos()` reads every page of the wallet's UTxOs and stops on `null`, an empty page, a page shorter than the limit, or a `PaginateError`.
- `normalizeWalletError(error)` returns `{ code, info }` for each CIP-30 error type, and for errors thrown as `Error` instances, nested under `error`, `cause` or `data`, or as bare strings. A `PaginateError` also carries `maxSize`. `APIErrorCode`, `TxSignErrorCode` and `TxSendErrorCode` hold the CIP-30 codes.
- `readUtxoRef(utxo)` returns the `txhash#index` reference at the head of a CIP-30 UTxO, with the index in any CBOR unsigned-integer width, and reads nothing else of it. It returns null when the head is not a two-element array holding a 32-byte hash and an unsigned integer, or when no output follows. `includesRewardAddress(addresses, stakeAddress)` checks that a stake address, in bech32 or hex, is one of the wallet's reward addresses.

## Wallet payment

`DepositField` lets a signed-in proposer pay a vote's treasury donation or payment from a CIP-30 wallet, or enter the hash of a payment transaction made another way. It is one group, in this order:

1. A lead sentence from the vote's requirements: "This ballot requires a treasury donation to submit your proposal.", "This ballot requires a payment to submit your proposal.", or "This ballot requires a treasury donation and a payment to submit your proposal." when both apply.
2. The payment criteria as text to copy: the treasury donation amount, the payment amount and address, the message identifier (the last line of the transaction's CIP-20 message), and the start and end of the payment window.
3. The transaction hash input, with a "Clear" button beside it while it holds a value, and a note on what a payment made another way must satisfy. While the field is empty, no intent is live and the field is enabled, a "Use a confirmed payment" button opens a second modal `<dialog>` listing the proposer's confirmed payments that a published proposal has not yet used. Choosing one fills the hash input and closes the dialog; Escape or Close dismisses it with nothing chosen. "Clear" opens a third modal `<dialog>` that shows the hash and warns that clearing removes it from the proposal and that the proposal cannot be submitted until a hash is entered again; "Cancel" has focus first, and only "Clear the hash" empties the field, moves focus to it, and makes no request.
4. The "Pay with a Cardano wallet" button, which opens a modal `<dialog>`.

The dialog shows the requirement (the treasury donation amount, and the payment amount and address, each as text to copy), the vote's acknowledgement text and its checkbox, the selected wallet on one line (with two or more CIP-30 wallets installed, a "Change wallet" button beside it opens a second dialog to pick another, or "Choose a wallet" when none is selected), and a confirm button that is enabled once the box is ticked and a wallet is chosen. Confirming starts the wallet path. While the transaction is built, signed and submitted the dialog shows the progress and, while the wallet signs, the transaction id beside the requirement. It closes once the intent is submitted. A refusal is shown in the dialog, which stays open. Before confirming, Escape or the close button dismisses it with nothing started. Closing it once signing has started does not cancel or change the intent; the form keeps showing the state. Focus moves into the dialog when it opens and back to the button when it closes, or to the status line when the button is hidden or disabled. In the wallet dialog, focus starts on the current wallet, or on the first when none is selected, and returns to the "Change wallet" button when it closes, or to the first control of the pay dialog when that button is gone or disabled. Escape or Close dismisses the wallet dialog alone, with the choice unchanged.

`WalletDeposit` is the button, the dialog and the status line alone, for a host that lays out the rest itself with a shared `controller`. Both use native elements with the theme's Tailwind classes, so the host registers the package as a Tailwind source.

```svelte
<script>
  import { DepositField } from '@lerna-labs/ekklesia-ui/deposit';

  let { request, voteId, stakeAddress } = $props();
  let txHash = $state('');
  const base = `/api/v0/votes/${voteId}/deposit`;
  const urlFor = (phase, { intentId } = {}) =>
    phase === 'state'
      ? base
      : phase === 'prepare'
        ? `${base}/intents`
        : phase === 'witness'
          ? `${base}/intents/${intentId}/witness`
          : `${base}/intents/${intentId}`;
</script>

<DepositField {request} {urlFor} networkId={0} {stakeAddress} bind:value={txHash} />
```

The host supplies `urlFor`. The proposal module serves the four routes it names: `GET /api/v0/votes/:voteId/deposit`, `POST /api/v0/votes/:voteId/deposit/intents`, `POST /api/v0/votes/:voteId/deposit/intents/:intentId/witness` and `DELETE /api/v0/votes/:voteId/deposit/intents/:intentId`.

| Prop              | Meaning                                                                                                                                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request`         | `request(path, { method, body })`, resolving to `{ ok, status, data }` for every HTTP status and rejecting only when the server cannot be reached. Every request goes through it; the package never calls `fetch`.   |
| `urlFor`          | `urlFor(phase, ctx)` returns the path for `state` (GET), `prepare` (POST), `witness` (POST) and `cancel` (DELETE). `ctx.intentId` is set for `witness` and `cancel`.                                                 |
| `networkId`       | Required: 0 for a test network, 1 for mainnet, compared with the wallet's `getNetworkId()`. Without it the wallet path does not start.                                                                               |
| `stakeAddress`    | The session's stake address. The wallet must list it among its reward addresses.                                                                                                                                     |
| `preferredWallet` | Optional. The `window.cardano` key of the wallet to select first, such as `eternl`, for the wallet the proposer signed in with.                                                                                      |
| `value`           | Bindable. The payment transaction hash, entered, chosen from the proposer's confirmed payments, or set to a wallet payment's transaction id once the intent is `submitted` or `on_chain` and when it is `confirmed`. |
| `proposalId`      | The proposal being edited; absent for a new proposal. It decides which tag a confirmed payment gets.                                                                                                                 |
| `disabled`        | Disables every control.                                                                                                                                                                                              |
| `labels`          | Any subset of `defaultLabels`, the English strings the component shows.                                                                                                                                              |
| `onStateChange`   | Called with the controller's snapshot on every change.                                                                                                                                                               |
| `onSettled`       | Called with `{ state: 'confirmed', txHash }` or `{ state: 'expired', txId }`.                                                                                                                                        |

`WalletDeposit` also takes `controller`, a controller shared with a parent, which then starts and destroys it. When `controller` is given, `request`, `urlFor`, `networkId`, `stakeAddress`, `preferredWallet`, `onStateChange` and `onSettled` are not used. `value` is still written to the controller, so a host that shares one binds `value` as well, and `labels` and `disabled` apply as usual. It reads `controller` once when it is set up, so a host that needs a different one mounts a new component. Without `controller` it follows the current `request`, `urlFor`, `networkId`, `stakeAddress` and `preferredWallet`.

The wallet is selected in this order, each time the list of installed wallets or `preferredWallet` changes: the wallet the user chose, if still installed; else `preferredWallet`, if installed; else the wallet already selected, if still installed; else the only installed wallet; else none. A wallet the user chose is never replaced by `preferredWallet`. The pay dialog shows the selected wallet on one line. With two or more wallets installed a "Change wallet" button beside it opens a second dialog listing every installed wallet; with two or more installed and none selected the line reads "No wallet chosen", the button reads "Choose a wallet", and paying stays disabled until one is chosen. While a payment is in progress the selected wallet does not change. The stake-key check applies to whichever wallet is used.

The component stores nothing in the browser. On mount it reads `state` and resumes the proposer's live intent for the vote; a proposer has at most one live intent per vote. On the wallet path it waits for the acknowledgement box in the dialog to be ticked, connects the wallet, refuses a wallet on another network or without the session's stake address, sends the references of the wallet's UTxOs (at most 200) to `prepare`, and shows the transaction id that `prepare` returns in the dialog beside the requirement. It calls `signTx(tx, true)`, sends the answer to `witness` unchanged, and hands the signed transaction to the wallet's `submitTx`, ignoring a failure there. It then reads `state` until the intent is `confirmed` or `expired`. When the intent is first read as `submitted` or `on_chain`, `value` becomes the transaction id, once per intent, so the hash input shows it while the confirmations are awaited; the backend still refuses a hash until it has them. On `confirmed`, `value` is the transaction hash and `onSettled` is called. On `expired`, `value` is cleared only if it still equals that intent's transaction id. Nothing is written to `value` while `prepare` or signing is under way. It decodes no transaction bytes. While an intent is live the hash input is disabled, and once a hash is set the wallet path is disabled.

`createDepositController(options)` is the same state machine without the markup. It takes `request`, `urlFor`, `networkId`, `stakeAddress`, `preferredWallet`, `onStateChange` and `onSettled`, and returns `start`, `pay`, `cancel`, `selectWallet`, `setAcknowledged`, `setValue`, `useDeposit`, `reload`, `refresh`, `subscribe` and `destroy`.

### Responses the component reads

`state` answers with:

- `requirement`: `{ treasuryDonation, depositAddress, depositAmount }`, amounts in lovelace.
- `depositCode`, `invalidBefore`, `invalidHereafter`, `invalidBeforeTime` and `invalidHereafterTime`: shown above the hash input as text to copy; `depositCode` is labelled "Message identifier". Each bound of the window is shown as its UTC time, formatted `YYYY-MM-DD HH:MM:SS UTC`, followed by its slot in smaller, muted text, for example `2026-12-11 00:00:00 UTC (slot 141264000)`. The times are ISO 8601 UTC strings with a `Z` suffix and whole seconds, each the time at which that slot begins. A time that is absent or not in that form is read as null, and the bound then shows its slot alone.
- `acknowledgement`: `{ text, label, version, hash }`. The dialog shows `text` and a checkbox labelled `label`, calls `prepare` only once the box is ticked, and sends `version` and `hash` back with it.
- `walletPath`: `{ available, reason }`. With `available: false` only the hash option is shown, with the reason.
- `intent`: the live or last intent, `{ id, state, txId, validityEndTime }`, where `validityEndTime` is an ISO 8601 time. After the backend has signed, the component shows the time left before a new attempt is possible, counted as six minutes after `validityEndTime`.
- `confirmedDeposits`: `[{ txHash, draftProposalIds }]`, each offered as the value in the list dialog. `draftProposalIds` is optional: the ids of the proposer's own draft proposals that use that payment. A payment is tagged "This proposal" when `proposalId` is among them, and "In use" when any other id is. When the field is absent or is not an array of strings, the payment has no tag.

`prepare` is sent `{ utxoRefs, walletName, acknowledgement: { version, hash } }` and answers `{ intent, tx }` with the unsigned transaction. `witness` is sent `{ witness }` and answers `{ intent, tx }` with the signed transaction. `cancel` voids a `prepared` intent.

A refusal is a response outside 2xx whose `data.code` is one of `REFUSAL_CODES`. Each maps to a message:

| Code                                                           | Message                                                              |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| `DEPOSIT_UNAVAILABLE`, `INSTANCE_ID_NOT_SET`, `OUTSIDE_WINDOW` | `cannotStart`                                                        |
| `SESSION_TYPE_UNSUPPORTED`                                     | `sessionUnsupported`, with only the hash option                      |
| `ACKNOWLEDGEMENT_OUTDATED`                                     | `acknowledgementOutdated`, with the current acknowledgement unticked |
| `LIVE_INTENT_EXISTS`                                           | none: the live intent is resumed                                     |
| `NO_ELIGIBLE_INPUTS`, `INSUFFICIENT_FUNDS`                     | `notEnoughAda`                                                       |
| `VALIDITY_TOO_SHORT`                                           | `validityTooShort`                                                   |
| `STAKE_KEY_NOT_SIGNED`, `WITNESS_MISSING`                      | `walletUnsupported`, pointing to the hash option                     |
| `PROVIDER_UNAVAILABLE`, or any 503                             | `providerUnavailable`                                                |

Any other refusal shows `cannotStart`. In the wallet, a declined signature shows `declined`, and a `ProofGeneration` or `InvalidRequest` error from `signTx` shows `walletUnsupported`. A UTxO whose head `readUtxoRef` cannot read stops the attempt before `prepare` with `walletUnreadable`, which points to the hash option; no reference is guessed. A CIP-30 account change reconnects and repeats the network and stake address checks without a message.

## Development

```sh
npm ci
npm run lint
npm run check
npm test
npm run build
npm run size
```

`npm run build` packages `src/lib` into `dist/` and runs `publint` over the result. `npm test` runs the wallet module, the controller and the components against a fake CIP-30 wallet and a stubbed `request`. `npm run size` builds the package and reports the `wallet` and `deposit` exports minified and gzipped, with the Svelte runtime left out, and fails above 15 KB.
