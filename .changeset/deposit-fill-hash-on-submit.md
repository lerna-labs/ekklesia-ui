---
"@lerna-labs/ekklesia-ui": patch
---

Fill the deposit transaction id into the hash field as soon as a wallet deposit's intent is `submitted` or `on_chain`, instead of waiting for `confirmed`. The transaction id is filled in once per intent, and `confirmed` still sets the value to the transaction hash. On `expired` the value is cleared only if it still equals that intent's transaction id. `onSettled`, the intent states and the requests made are unchanged, and the backend still refuses the hash until it has its confirmations.
