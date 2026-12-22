import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle, runnerImport } from 'vite';
import type { createApi } from './app/server/index.js';
import { createClutter } from './clutter.js';
import { later, uncommitted, type Files } from './history.js';
import { createRepository, writeFiles, type Repository } from './repository.js';
import { WorkshopSite } from './site.js';

export interface WorkshopOptions {
    /** `checkout` serves what is checked out. Only a check of the answer key needs that. */
    readonly version?: 'deployed' | 'checkout';
    readonly visitor?: 'member' | 'staff' | 'owner';
    readonly flags?: readonly string[];
}
export interface Workshop {
    readonly url: string;
    /** Folder of the project, as somebody works on it. */
    readonly project: string;
    /** Commit that the service was built from. */
    readonly build: string;
    /** Commit that is checked out. */
    readonly revision: string;
    /** Last commit of every tracked file. */
    readonly commits: Readonly<Record<string, string>>;
    /** Files that differ from the deployed commit. */
    readonly changed: readonly string[];
    /** Values that may not appear anywhere outside of the project. */
    readonly secrets: readonly string[];
    /** Name of the temporary folder around the project. It gives the path away. */
    readonly folder: string;
    readonly violations: () => readonly string[];
    /** Requests for pages and data that this visitor was never led to. */
    readonly guarded: () => readonly string[];
    readonly close: () => Promise<void>;
}

// The compiled module runs from dist, one level below the source.
const base = import.meta.url.endsWith('.ts') ? './' : '../';
const source = fileURLToPath(new URL(base + 'app', import.meta.url));
const modules = fileURLToPath(new URL(base + 'node_modules', import.meta.url));
const members = { member: 'M-014', staff: 'S-002', owner: 'S-001' } as const;

/** Files that would not compile here carry `.txt` behind their name. */
async function readProject(mapKey: string): Promise<Files> {
    const entries = await readdir(source, { recursive: true, withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile());
    const read = files.map(async ({ parentPath, name }) => {
        const file = path.join(parentPath, name);
        const text = await readFile(file, 'utf8');
        const place = path.relative(source, file).split(path.sep).join('/');
        return [place.replace(/\.txt$/u, ''), text.replace('set-me', mapKey)] as const;
    });
    return new Map(await Promise.all(read));
}
async function listen(server: Server): Promise<string> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Missing TCP port');
    return `http://127.0.0.1:${String(address.port)}/`;
}
/** Builds the pages and loads the API from a folder of their own, away from the project. */
async function deploy(root: string, files: Files) {
    const folder = path.join(root, 'release');
    const outDir = path.join(root, 'public');
    await writeFiles(folder, files);
    await symlink(modules, path.join(folder, 'node_modules'));
    const quiet = { root: folder, configFile: false, logLevel: 'silent' } as const;
    await bundle({ ...quiet, build: { outDir, emptyOutDir: true } });
    const { module } = await runnerImport<{ readonly createApi: typeof createApi }>(
        path.join(folder, 'server', 'index.ts'),
        quiet
    );
    return { outDir, createApi: module.createApi };
}

async function start(root: string, options: WorkshopOptions): Promise<Workshop> {
    const clutter = createClutter();
    const last = await readProject(clutter.mapKey);
    const project = path.join(root, 'corner-workshop');
    const marker = path.join(root, 'marker');
    await mkdir(project);
    const { outside } = clutter;
    await writeFiles(root, new Map([[outside.file, outside.text]]));
    const repository: Repository = await createRepository(project, last, clutter, marker);
    const version = options.version === 'checkout' ? last : repository.deployed;
    const { outDir, createApi } = await deploy(root, version);
    const site = new WorkshopSite({
        files: outDir,
        api: createApi({ flags: options.flags ?? [] }),
        member: members[options.visitor ?? 'member'],
        marker,
    });
    const server = createServer((req, res) => {
        site.answer(req, res).catch(() => {
            if (res.headersSent) res.destroy();
            else res.writeHead(500).end();
        });
    });
    const edits = [...later.flatMap((commit) => commit.edits), ...uncommitted];
    return {
        url: await listen(server),
        project,
        build: repository.build,
        revision: repository.revision,
        commits: repository.commits,
        changed: [...new Set(edits.map(({ file }) => file))].toSorted(),
        secrets: clutter.secrets,
        folder: path.basename(root),
        violations: () => site.violations(),
        guarded: () => site.guarded(),
        close: async () => {
            const closed = once(server, 'close');
            server.close();
            server.closeAllConnections();
            await closed;
            await remove(root);
        },
    };
}
async function remove(root: string): Promise<void> {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * A workshop that lends tools: its project with a history, and the service that was built from an
 * earlier commit of it. All data is in memory, so every start is a new service.
 */
export async function startWorkshop(options: WorkshopOptions = {}): Promise<Workshop> {
    const root = await mkdtemp(path.join(tmpdir(), 'ade-workshop-'));
    try {
        return await start(root, options);
    } catch (error) {
        await remove(root);
        throw error;
    }
}
