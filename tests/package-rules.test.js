// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const lib = join(root, 'src/lib');

/** @param {string} dir */
function walk(dir) {
  /** @type {string[]} */
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

const files = walk(lib);
const sources = files
  .filter((file) => /\.(js|svelte)$/.test(file))
  .map((file) => ({ file: relative(root, file), text: readFileSync(file, 'utf8') }));

/** @param {RegExp} pattern */
function offenders(pattern) {
  return sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
}

describe('package rules', () => {
  it('never calls fetch or XMLHttpRequest', () => {
    expect(offenders(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|EventSource|WebSocket/)).toEqual([]);
  });

  it('stores nothing in the browser', () => {
    expect(offenders(/localStorage|sessionStorage|indexedDB|document\.cookie|caches\./)).toEqual(
      [],
    );
  });

  it('imports nothing from $app and reads no import.meta.env', () => {
    expect(offenders(/\$app\/|import\.meta\.env/)).toEqual([]);
  });

  it('imports only relative paths and svelte', () => {
    const imports = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/g)].map((m) => ({
        file,
        specifier: m[1],
      })),
    );
    expect(imports.length).toBeGreaterThan(0);
    const bad = imports.filter(
      ({ specifier }) =>
        !specifier.startsWith('./') && !specifier.startsWith('../') && specifier !== 'svelte',
    );
    expect(bad).toEqual([]);
  });

  it('ships no WebAssembly and has no runtime dependencies', () => {
    expect(files.filter((file) => /\.wasm$/.test(file))).toEqual([]);
    expect(offenders(/WebAssembly/)).toEqual([]);
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(Object.keys(pkg.peerDependencies)).toEqual(['svelte']);
  });
});
