import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
for (const file of ['vitest.txt', 'playwright.txt', 'unit.txt', 'browser.txt']) {
    copyFileSync(path.join(portable, file), path.join(quality, file));
}

/** A silent mismatch would ship a config that fails in every new project. */
function replaceOnce(text: string, from: string, to: string): string {
    const parts = text.split(from);
    if (parts.length !== 2) throw new Error('Expected exactly one: ' + from);
    return parts.join(to);
}

// Projects get a single config file, so the rule ADE lints itself with is written into it.
const classRule = replaceOnce(
    readFileSync(new URL('eslint/max-lines-per-class.mjs', import.meta.url), 'utf8'),
    'export default {',
    'const maxLinesPerClass = {'
);
writeFileSync(
    path.join(quality, 'eslint.txt'),
    replaceOnce(
        readFileSync(path.join(portable, 'eslint.txt'), 'utf8'),
        '// ADE_MAX_LINES_PER_CLASS',
        classRule.trimEnd()
    )
);

const compilerOptions = {
    ...base.compilerOptions,
    jsx: 'preserve',
};

for (const name of ['tsconfig.json', 'tsconfig-tests.json'])
    writeFileSync(path.join(quality, name), JSON.stringify({ compilerOptions }, null, 4) + '\n');
