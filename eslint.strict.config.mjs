import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import base from './eslint.config.mjs';

const tests = ['**/__tests__/**', '**/*.{spec,test}.{ts,tsx,mts,cts}'];
// ADE packages keep their sources directly under packages/<layer>/<package>.
const products = ['{apps,packages}/**/*.{ts,tsx,mts,cts}'];

export default defineConfig(
    base,
    {
        ...reactHooks.configs.flat.recommended,
        files: ['apps/web/**/*.{ts,tsx,mts,cts}', '**/*.tsx'],
    },
    {
        files: ['**/*.{ts,tsx,mts,cts}'],
        rules: {
            'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
            'no-promise-executor-return': 'error',
            'no-template-curly-in-string': 'error',
            '@typescript-eslint/no-import-type-side-effects': 'error',
            '@typescript-eslint/consistent-type-imports': 'error',
        },
    },
    {
        files: ['**/*.{ts,tsx,mts,cts}'],
        ignores: [...tests, '**/testing/**', '**/temp/**'],
        rules: {
            complexity: ['error', 15],
            'max-depth': ['error', 4],
            'max-lines-per-function': [
                'error',
                { max: 30, skipBlankLines: true, skipComments: true },
            ],
            'max-params': ['error', 5],
        },
    },
    {
        files: products,
        ignores: [...tests, '**/tests/**', '**/testing/**', '**/temp/**', '**/*.d.{ts,mts,cts}'],
        rules: {
            complexity: ['error', 10],
            'max-depth': ['error', 3],
            'max-statements': ['error', 12],
        },
    },
    {
        files: products,
        ignores: [...tests, '**/tests/**'],
        rules: {
            '@typescript-eslint/no-unsafe-type-assertion': 'error',
            '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
        },
    }
);
