---
"@lerna-labs/ekklesia-ui": patch
---

The deposit components now show each bound of the deposit window as a UTC time, formatted `YYYY-MM-DD HH:MM:SS UTC`, with its slot after it in smaller, muted, selectable text. The times are read from the `state` response fields `invalidBeforeTime` and `invalidHereafterTime`, and a bound whose time is absent or malformed shows its slot alone. The default labels `invalidBefore` and `invalidHereafter` now read "Start of the deposit window" and "End of the deposit window", `hashHelp` now refers to the window shown above, and a new `slot` label formats the slot. A host that passes its own `labels` for these keys is unaffected, except that `hashHelp` no longer receives `{invalidBefore}` and `{invalidHereafter}`.
