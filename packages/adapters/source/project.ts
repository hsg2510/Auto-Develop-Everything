import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { blobName, GitReader, type Commit } from './git.js';
import { forbidden, generated, isTest, languageOf, type Language } from './secrets.js';

const MAX_FILES = 6000;
const MAX_FILE = 512 * 1024;
const MAX_TOTAL = 48 * 1024 * 1024;
export interface SourceText {
    /** Relative to the approved folder, with forward slashes. */
    readonly file: string;
    readonly text: string;
    readonly language: Language;
    readonly test: boolean;
}
export interface ProjectFiles {
    readonly root: string;
    readonly sources: readonly SourceText[];
    readonly counts: {
        readonly read: number;
        readonly skipped: number;
        readonly unsupported: number;
    };
    readonly warnings: readonly string[];
    readonly revision: string | null;
    readonly dirty: boolean;
    readonly build: { readonly revision: string | null; readonly relation: Relation };
    changeOf(file: string): Commit | undefined;
    /** Whether the file differs from the deployed build. Null when nobody knows. */
    sinceBuild(file: string): boolean | null;
}
type Relation = 'same' | 'different' | 'unknown';

/** The real folder. A name that leads elsewhere is resolved once, before anything is read. */
export async function approvedRoot(folder: string): Promise<string> {
    const root = await realpath(path.resolve(folder)).catch(() => null);
    const info = root === null ? undefined : await lstat(root);
    if (root === null || info?.isDirectory() !== true) throw new Error('Source folder not found');
    if (root === path.parse(root).root) throw new Error('Source folder is too broad');
    return root;
}
export async function walk(root: string, folder = ''): Promise<readonly string[]> {
    const found: string[] = [];
    const entries = await readdir(path.join(root, folder), { withFileTypes: true });
    for (const entry of entries) {
        const file = folder === '' ? entry.name : folder + '/' + entry.name;
        if (found.length > MAX_FILES) break;
        if (entry.isDirectory() && !forbidden(file + '/x')) found.push(...(await walk(root, file)));
        if (entry.isFile()) found.push(file);
    }
    return found;
}
/** Reads a regular file inside of the root. Links are not followed, not even on the way there. */
export async function read(root: string, file: string): Promise<Uint8Array | undefined> {
    const full = path.join(root, file);
    try {
        if (path.relative(root, full).startsWith('..')) return undefined;
        if ((await realpath(path.dirname(full))) !== path.dirname(full)) return undefined;
        const handle = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
            const info = await handle.stat();
            return info.isFile() && info.size <= MAX_FILE ? await handle.readFile() : undefined;
        } finally {
            await handle.close();
        }
    } catch {
        return undefined;
    }
}

class Collection {
    readonly sources: SourceText[] = [];
    readonly warnings: string[] = [];
    readonly blobs = new Map<string, Uint8Array>();
    skipped = 0;
    unsupported = 0;
    #bytes = 0;
    constructor(private readonly root: string) {}
    async take(files: readonly string[]): Promise<void> {
        for (const file of files.toSorted()) {
            const language = languageOf(file);
            if (forbidden(file)) this.skipped++;
            else if (language === 'unsupported') this.unsupported++;
            else if (language !== 'other') await this.#read(file, language);
        }
    }
    async #read(file: string, language: Language): Promise<void> {
        const full = this.sources.length >= MAX_FILES || this.#bytes > MAX_TOTAL;
        const data = full ? undefined : await read(this.root, file);
        if (full && !this.warnings.includes('source-too-large'))
            this.warnings.push('source-too-large');
        const text = data && new TextDecoder().decode(data);
        if (!data || text === undefined || generated(text)) {
            this.skipped++;
            return;
        }
        this.#bytes += data.byteLength;
        this.blobs.set(file, data);
        this.sources.push({ file, text, language, test: isTest(file) });
    }
}

interface State {
    readonly revision: string | null;
    readonly changed: ReadonlySet<string>;
    readonly history: ReadonlyMap<string, Commit>;
}
/** Files that were changed since the commit, as far as they were read. */
async function stateOf(
    git: GitReader,
    files: readonly string[],
    blobs: Collection['blobs']
): Promise<State> {
    const revision = await git.head();
    if (revision === null) return { revision, changed: new Set(), history: new Map() };
    const [tree, history] = await Promise.all([git.tree(revision), git.history()]);
    const present = new Set(files);
    const edited = [...blobs].filter(([file, data]) => {
        const name = tree.get(file);
        return name === undefined || name !== blobName(data, name);
    });
    const added = files.filter((file) => !tree.has(file) && languageOf(file) !== 'other');
    const removed = [...tree.keys()].filter((file) => !present.has(file));
    return {
        revision,
        history,
        changed: new Set([...edited.map(([file]) => file), ...added, ...removed]),
    };
}
async function buildOf(git: GitReader, { revision, changed }: State, name: string | undefined) {
    const unknown = { revision: name ?? null, relation: 'unknown', since: undefined } as const;
    const build = name === undefined ? null : await git.resolve(name);
    if (build === null || revision === null) return unknown;
    const since = new Set([...(await git.between(build, revision)), ...changed]);
    const relation: Relation = build === revision && changed.size === 0 ? 'same' : 'different';
    return { revision: build, relation, since };
}

/** Everything that an analysis may see of a project. Nothing of it is ever executed. */
export async function readProject(
    folder: string,
    build: string | undefined
): Promise<ProjectFiles> {
    const root = await approvedRoot(folder);
    const git = new GitReader(root);
    const listed = await git.files();
    const files = listed ?? (await walk(root));
    const collection = new Collection(root);
    await collection.take(files);
    const { sources, skipped, unsupported, warnings, blobs } = collection;
    const state = await stateOf(git, files, blobs);
    const deployed = await buildOf(git, state, build);
    if (state.revision === null) warnings.push('source-without-revision');
    if (build !== undefined && !deployed.since) warnings.push('source-build-unknown');
    const { revision, changed, history } = state;
    return {
        root,
        sources,
        warnings,
        revision,
        counts: { read: sources.length, skipped, unsupported },
        dirty: changed.size > 0,
        build: { revision: deployed.revision, relation: deployed.relation },
        changeOf: (file) => history.get(file),
        sinceBuild: (file) => deployed.since?.has(file) ?? null,
    };
}
