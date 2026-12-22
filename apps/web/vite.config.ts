import { defineConfig } from 'vite';

export default defineConfig({
    // The declarations of the type check live beside it in dist.
    build: { outDir: 'dist/app', emptyOutDir: true, modulePreload: { polyfill: false } },
});
