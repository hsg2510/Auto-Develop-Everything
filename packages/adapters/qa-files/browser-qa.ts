import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pathsUtil from 'node:path';
import {
    exploreHistorySchema,
    exploreReportSchema,
    id as runIdSchema,
    type ExploreHistory,
    type ExploreReport,
} from '@ade/contracts';
import type { BrowserQaFilesPort, HistoryScope, SealedBrowserQa } from '@ade/ports';
import { renderExploration } from './browser-qa-report.js';
import { findFolder, makeFolder, orMissing, readOwn, replaceFile, UnsafePath } from './store.js';

const CODE = ['.ade', 'browser-qa'] as const;
const ENTRY = 'index.mjs';
const MOST_FILES = 200;
const LARGEST = 1024 * 1024;
const privateFolder = 0o700;
const privateFile = 0o600;
const loopback = /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;

async function rootOf(project: string): Promise<string> {
    const root = await orMissing(realpath(pathsUtil.resolve(project)));
    if (root === undefined) throw new Error('Project folder not found');
    return root;
}
/** Modules of the project, relative to their folder. Other files are left alone. */
async function modulesIn(folder: string): Promise<readonly string[]> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    if (entries.some((entry) => entry.isSymbolicLink()))
        throw new Error('Browser QA linked elsewhere');
    return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
        .map((entry) => pathsUtil.relative(folder, pathsUtil.join(entry.parentPath, entry.name)));
}
async function copyModules(from: string, to: string): Promise<void> {
    const names = await modulesIn(from);
    if (!names.includes(ENTRY)) throw new Error('Browser QA missing');
    if (names.length > MOST_FILES) throw new Error('Browser QA too large');
    for (const name of names) {
        const source = pathsUtil.join(from, name);
        const { size } = await lstat(source);
        if (size > LARGEST) throw new Error('Browser QA too large');
        const target = pathsUtil.join(to, name);
        await mkdir(pathsUtil.dirname(target), { recursive: true });
        await copyFile(source, target);
    }
}
/** A local app gets another port with every start, and is still the same target. */
function targetOf({ origin, hostname, protocol }: URL): string {
    return loopback.test(hostname) ? `${protocol}//${hostname}` : origin;
}

/** Reads the browser QA code of a project and keeps the results elsewhere. */
export class BrowserQaFiles implements BrowserQaFilesPort {
    readonly #root: string;
    constructor(root: string) {
        this.#root = pathsUtil.resolve(root);
    }
    async seal(project: string): Promise<SealedBrowserQa> {
        const root = await rootOf(project);
        const source = await findFolder(root, CODE).catch((error: unknown) => {
            throw error instanceof UnsafePath ? new Error('Browser QA linked elsewhere') : error;
        });
        if (source === undefined) throw new Error('Browser QA missing');
        const folder = await realpath(await mkdtemp(pathsUtil.join(tmpdir(), 'ade-browser-qa-')));
        const close = () => rm(folder, { recursive: true, force: true });
        try {
            await copyModules(source, folder);
        } catch (error) {
            await close();
            throw error;
        }
        return { folder, close };
    }
    async history(scope: HistoryScope): Promise<ExploreHistory> {
        const { folder, name } = await this.#historyFile(scope);
        try {
            const text = await readOwn(pathsUtil.join(folder, name), name);
            return exploreHistorySchema.parse(JSON.parse(text ?? ''));
        } catch {
            return { version: 1, tries: [] };
        }
    }
    async remember(scope: HistoryScope, input: ExploreHistory): Promise<void> {
        const { folder, name } = await this.#historyFile(scope);
        const history = exploreHistorySchema.parse(input);
        await replaceFile(
            pathsUtil.join(folder, name),
            JSON.stringify(history) + '\n',
            privateFile
        );
    }
    // The browser masks credentials first. Only masked pictures cross this port.
    async capture(runId: string, name: string, data: Uint8Array): Promise<string> {
        const webp = Buffer.from(data.subarray(8, 12)).toString('latin1') === 'WEBP';
        const file = `${runIdSchema.parse(name)}.${webp ? 'webp' : 'png'}`;
        const folder = await this.#folder('browser-qa-runs', runIdSchema.parse(runId));
        await replaceFile(pathsUtil.join(folder, file), data, privateFile);
        return file;
    }
    async publish(input: ExploreReport): Promise<readonly string[]> {
        const report = exploreReportSchema.parse(input);
        const folder = await this.#folder('browser-qa-runs', report.runId);
        const json = pathsUtil.join(folder, 'report.json');
        const markdown = pathsUtil.join(folder, 'report.md');
        await replaceFile(json, JSON.stringify(report, null, 4) + '\n', privateFile);
        await replaceFile(markdown, renderExploration(report), privateFile);
        return [json, markdown];
    }

    async #historyFile({ project, target }: HistoryScope): Promise<{
        readonly folder: string;
        readonly name: string;
    }> {
        const scope = JSON.stringify([await rootOf(project), targetOf(target)]);
        const key = createHash('sha256').update(scope).digest('hex').slice(0, 24);
        return { folder: await this.#folder('browser-qa-history'), name: key + '.json' };
    }
    async #folder(...parts: readonly string[]): Promise<string> {
        const above = pathsUtil.dirname(this.#root);
        await makeFolder(above, [pathsUtil.basename(this.#root)], privateFolder);
        return makeFolder(this.#root, parts, privateFolder);
    }
}
