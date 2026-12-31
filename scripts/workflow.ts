import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import base from '../tsconfig.base.json' with { type: 'json' };

// Share the portable guides with the repository skill. Keep ADE's own build rules local.
const shared = '.agents/skills/ade-develop';
const portable = 'apps/cli/workflow';
// The whole folder is shipped. A guide of another branch must not stay behind.
rmSync('apps/cli/dist/workflow', { recursive: true, force: true });
for (const [folder, file] of [
    [portable, 'SKILL.md'],
    [portable, 'references/quality-review.md'],
    [shared, 'assets/spec-template.md'],
    [shared, 'assets/design-template.md'],
    [shared, 'references/gof.md'],
    [shared, 'references/example-map.md'],
    [shared, 'references/spec-format.md'],
    [shared, 'references/qa.md'],
    [shared, 'references/qa-agent.md'],
] as const) {
    const target = path.join('apps/cli/dist/workflow', file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(folder, folder === portable ? path.basename(file) : file), target);
}

// Stands beside the compiled launcher, which is copied into projects together with it.
copyFileSync(
    'packages/adapters/runtime/ade.lock.json',
    'packages/adapters/runtime/dist/ade.lock.json'
);

const quality = 'apps/cli/dist/workflow/quality';
mkdirSync(quality, { recursive: true });
copyFileSync('.prettierrc', path.join(quality, 'prettier.json'));
for (const file of ['eslint.txt', 'vitest.txt', 'playwright.txt', 'unit.txt', 'browser.txt']) {
    copyFileSync(path.join(portable, file), path.join(quality, file));
}

writeFileSync(
    path.join(quality, 'tsconfig.json'),
    JSON.stringify(
        {
            compilerOptions: { ...base.compilerOptions, jsx: 'preserve' },
            include: ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'],
            exclude: ['node_modules', 'dist', 'build', 'coverage', '.ade'],
        },
        null,
        4
    ) + '\n'
);

writeFileSync(
    path.join(quality, 'tsconfig-tests.json'),
    JSON.stringify(
        {
            compilerOptions: { ...base.compilerOptions, jsx: 'preserve' },
            include: [
                'vitest.config.mts',
                'playwright.config.ts',
                'tests/**/*.ts',
                'tests/**/*.tsx',
                'tests/**/*.mts',
                'tests/**/*.cts',
            ],
        },
        null,
        4
    ) + '\n'
);
