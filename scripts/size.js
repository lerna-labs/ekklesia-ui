// Measures the wallet and deposit exports as a host bundles them: the built `dist/` entries,
// compiled for the client, minified and gzipped, with the Svelte runtime left external.
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const LIMIT_BYTES = 15 * 1024;
const entries = ['../dist/wallet/index.js', '../dist/deposit/index.js'].map((path) =>
  fileURLToPath(new URL(path, import.meta.url)),
);

const virtualEntry = {
  name: 'size-entry',
  resolveId(id) {
    return id === 'size-entry' ? '\0size-entry' : null;
  },
  load(id) {
    if (id !== '\0size-entry') return null;
    return entries.map((path) => `export * from ${JSON.stringify(path)};`).join('\n');
  },
};

const result = await build({
  configFile: false,
  logLevel: 'silent',
  plugins: [virtualEntry, svelte({ configFile: false })],
  build: {
    write: false,
    minify: 'esbuild',
    rollupOptions: {
      input: 'size-entry',
      preserveEntrySignatures: 'strict',
      external: (id) => id === 'svelte' || id.startsWith('svelte/'),
      output: { format: 'es' },
    },
  },
});

const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const code = outputs
  .filter((chunk) => chunk.type === 'chunk')
  .map((chunk) => chunk.code)
  .join('\n');
const minified = Buffer.byteLength(code);
const gzipped = gzipSync(code, { level: 9 }).length;

console.log(`minified: ${minified} bytes`);
console.log(`minified and gzipped: ${gzipped} bytes (${(gzipped / 1024).toFixed(1)} KB)`);
if (gzipped > LIMIT_BYTES) {
  console.error(`over the ${LIMIT_BYTES} byte budget`);
  process.exit(1);
}
