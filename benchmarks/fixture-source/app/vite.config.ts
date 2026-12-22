import { defineConfig } from 'vite';

export default defineConfig({
    server: { port: 5180, proxy: { '/api': 'http://127.0.0.1:5181' } },
    build: { outDir: 'dist' },
});
