import { realpath } from 'node:fs/promises';
import pathsUtil from 'node:path';
import type { Bug, QaLedger } from '@ade/contracts';
import type { QaProjectPort, QaProjectState } from '@ade/ports';
import { loadRecords, storeBug, storeLedger } from './records.js';
import { loadSpecs } from './specs.js';
import { orMissing } from './store.js';
import { loadTests } from './test-files.js';

async function rootOf(project: string): Promise<string> {
    const root = await orMissing(realpath(pathsUtil.resolve(project)));
    if (root === undefined) throw new Error('Project folder not found');
    return root;
}

/** Reads documents and tests, and keeps the bug reports and the ledger in `docs/qa`. */
export class ProjectFiles implements QaProjectPort {
    async load(project: string): Promise<QaProjectState> {
        const root = await rootOf(project);
        const [{ specs, problems, warnings }, tests, records] = await Promise.all([
            loadSpecs(root),
            loadTests(root),
            loadRecords(root),
        ]);
        const { bugs, ledger } = records;
        const all = [...problems, ...records.problems];
        return { specs, problems: all, warnings, tests, bugs, ledger };
    }
    async saveBug(project: string, bug: Bug, capture?: string): Promise<string> {
        return storeBug(await rootOf(project), bug, capture);
    }
    async saveLedger(project: string, ledger: QaLedger): Promise<void> {
        await storeLedger(await rootOf(project), ledger);
    }
}
