---
"@lerna-labs/ekklesia-ui": minor
---

Add the `wallet` and `deposit` subpath exports. `@lerna-labs/ekklesia-ui/wallet` finds CIP-30 wallets by the shape of their registration, connects with no extensions through a frozen wrapper of five methods that reads `getUtxos` page by page, and reads `code` and `info` from the error shapes wallets throw. `@lerna-labs/ekklesia-ui/deposit` adds a headless deposit controller and the `WalletDeposit` and `DepositField` components, which pay a vote's deposit from a CIP-30 wallet or take the hash of a deposit transaction made another way. They make every request through the injected `request`, store nothing in the browser, and carry no transaction builder and no WebAssembly.
