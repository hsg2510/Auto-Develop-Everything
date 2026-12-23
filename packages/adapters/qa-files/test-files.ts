import { readFile } from 'node:fs/promises';
import pathsUtil from 'node:path';
import { bugIdSchema, subjectIdSchema, type TestCase } from '@ade/contracts';
import { findTests } from './calls.js';
import { orMissing } from './store.js';
import { HOLE } from './tokens.js';
import { mapLimited, walk } from './walk.js';

const skipped = new Set([
    'node_modules',
    'dist',
    'build',
    'coverage',
    '.git',
    '.ade',
    'worktrees',
    '.worktrees',
    'test-results',
]);
const script = /\.[cm]?[jt]sx?$/u;
const named = /\.(?:test|spec|e2e-spec|cy)\.[^/]+$|(?:^|\/)__tests__\//u;
// Browser tests often take `test` from a file of the project that extends the one of Playwright.
const staged = /(?:^|\/)e2e\/|\.(?:e2e|e2e-spec|cy)\./u;
const shape = String.raw`(?:BUG-[\dA-F]{8}|(?!BUG-)[A-Z]{2}[A-Z\d]*(?:-[A-Z]{2}[A-Z\d]*)*-Q?\d{2,3})`;
const anywhere = new RegExp(shape, 'u');
// An ID beside an inserted value may be only a part of the real one.
const hole = HOLE.replaceAll(/[${}]/gu, String.raw`\$&`);
const whole = new RegExp(String.raw`(?<![\w-]|${hole})${shape}(?![\w-]|${hole})`, 'gu');

function idsOf(title: string): readonly string[] {
    const ids = [...title.matchAll(whole)].map(([id]) => id);
    return [...new Set(ids)].filter(
        (id) => subjectIdSchema.safeParse(id).success || bugIdSchema.safeParse(id).success
    );
}
export function readTests(file: string, source: string): readonly TestCase[] {
    // Most files of a project name no ID and need no closer look.
    if (!anywhere.test(source)) return [];
    const { browser, calls } = findTests(source);
    return calls.flatMap(({ title, line, active }): readonly TestCase[] => {
        const ids = idsOf(title);
        const level = browser || staged.test(file) ? 'e2e' : 'unit';
        return ids.length === 0
            ? []
            : [{ file, line, title: title.slice(0, 4096), level, ids, active }];
    });
}
/** Tests anywhere in the project whose title names a criterion, a question or a bug. */
export async function loadTests(root: string): Promise<readonly TestCase[]> {
    const files = await walk(root, '', {
        folder: (path) => !skipped.has(pathsUtil.posix.basename(path)),
        file: (path) => script.test(path) && named.test(path),
    });
    const tests = await mapLimited(files, 32, async (file) => {
        const source = await orMissing(readFile(pathsUtil.join(root, file), 'utf8'));
        return source === undefined ? [] : readTests(file, source);
    });
    return tests.flat();
}
