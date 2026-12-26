import { defineConfig } from 'vitest/config';
export default defineConfig({
    test: {
        include: ['**/*.test.ts'],
        exclude: [
            '.claude/worktrees/**',
            '.worktrees/**',
            'worktrees/**',
            '**/dist/**',
            '**/node_modules/**',
        ],
        testTimeout: 30_000,
    },
});
