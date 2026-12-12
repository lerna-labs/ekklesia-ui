---
"@lerna-labs/ekklesia-ui": patch
---

Fill the deposit transaction id into the hash field as soon as a wallet deposit's intent is `submitted` or `on_chain`, instead of waiting for `confirmed`. The value is written once per intent and is cleared on `expired` only if it still equals that intent's id. `onSettled`, the intent states and the requests made are unchanged, and the backend still refuses the hash until it has its confirmations.
