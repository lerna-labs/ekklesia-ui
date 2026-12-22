---
"@lerna-labs/ekklesia-ui": patch
---

Update the development-only `cross-spawn` dependency to 7.1.2, which clears GHSA-ghv9-86vm-4v8m (command injection on Windows when spawning batch files, affecting `>= 7.0.0, < 7.1.0`). The package does not ship `cross-spawn`.
