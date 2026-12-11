---
"@lerna-labs/ekklesia-ui": patch
---

Reword three default deposit labels to say the deposit window includes both of its slots: `invalidBefore` is now "First slot of the deposit window", `invalidHereafter` is "Last slot of the deposit window", and `hashHelp` now ends "and the transaction is in a block from slot {invalidBefore} to slot {invalidHereafter}, both included." A host that passes its own `labels` for these keys is unaffected.
