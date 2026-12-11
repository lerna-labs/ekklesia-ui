# @lerna-labs/ekklesia-ui

Shared Svelte components and theme for the Ekklesia platform, used by the voter frontend and the operator console.

## Install

```sh
npm install @lerna-labs/ekklesia-ui
```

The package requires Node 20 or later and Svelte 5.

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

## Development

```sh
npm ci
npm run lint
npm run check
npm run build
```

`npm run build` packages `src/lib` into `dist/` and runs `publint` over the result.
