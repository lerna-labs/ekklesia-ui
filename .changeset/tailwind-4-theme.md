---
"@lerna-labs/ekklesia-ui": minor
---

Move to Tailwind CSS 4 and add a shared theme stylesheet, exported as `@lerna-labs/ekklesia-ui/theme.css`. It defines the color tokens in oklch with `@theme inline`, following the Intersect proposal module, so a host app imports it after `tailwindcss` and registers the package with `@source`.
