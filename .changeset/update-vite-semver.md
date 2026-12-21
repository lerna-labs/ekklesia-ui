---
"@lerna-labs/ekklesia-ui": patch
---

Update the development-only `vite` dependency to 6.4.6, which clears GHSA-p4f5-76q4-ffq7 (remote code execution through a network-exposed dev server, affecting `>= 4.0.0, < 6.4.6`). Update `semver` to 7.8.6, which clears GHSA-rfgr-cjwv-66j6 (affecting `>= 7.0.0, < 7.8.6`). Both are development dependencies that the published package does not depend on.
