import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  // Components are mounted in tests, so Svelte resolves to its client build.
  resolve: { conditions: ['browser'] },
  test: {
    environment: 'happy-dom',
    // Node 25 and later define a global localStorage that hides happy-dom's; this turns it off.
    execArgv: ['--no-experimental-webstorage'],
    include: ['tests/**/*.test.js'],
  },
});
