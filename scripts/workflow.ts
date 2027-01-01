import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import base from '../tsconfig.base.json' with { type: 'json' };

// Only ship the shared skill, never the host project's .ade/develop.md.
const shared = '.agents/skills/ade-develop';
const portable = 'apps/cli/workflow';
const workflow = 'apps/cli/dist/workflow';
rmSync(workflow, { recursive: true, force: true });
for (const file of [
    'SKILL.md',
    'references/quality-review.md',
    'assets/spec-template.md',
    'assets/design-template.md',
    'assets/develop-template.md',
    'references/gof.md',
    'references/example-map.md',
    'references/spec-format.md',
    'references/qa.md',
    'references/qa-agent.md',
    'references/browser-qa.md',
]) {
    const target = path.join(workflow, file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(shared, file), target);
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
