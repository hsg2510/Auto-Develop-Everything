import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Rights of what is written. Nobody else may read what an agent keeps outside of the project. */
export interface Modes {
    readonly file: number;
    readonly folder: number;
}
const secret: Modes = { file: 0o600, folder: 0o700 };
const LINKED = 'Agent folder linked elsewhere';
/** Files that a version consists of. Anything else in the draft is refused. */
export const versioned = /^(?:agent\.json|(?:checks|lib)\/[a-z\d]+(?:-[a-z\d]+)*\.mjs)$/u;
export type Files = ReadonlyMap<string, string>;

function missing(error: unknown): null {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
}
async function isLink(target: string): Promise<boolean | null> {
    const info = await lstat(target).catch(missing);
    return info === null ? null : info.isSymbolicLink();
}
async function makeFolder(folder: string, mode: number): Promise<string> {
    await mkdir(folder, { recursive: true, mode });
    return folder;
}
/** Readers see the old or the new content, never a part. */
async function replaceFile(file: string, data: string | Uint8Array, modes: Modes): Promise<void> {
    await makeFolder(path.dirname(file), modes.folder);
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
        await writeFile(temp, data, { flag: 'wx', mode: modes.file });
        await rename(temp, file);
    } finally {
        await rm(temp, { force: true });
    }
}
/** The real place of a path, of which the last parts may not exist yet. */
export async function realPlace(target: string): Promise<string> {
    const found = await realpath(target).catch(missing);
    if (found !== null) return found;
    // A link that leads nowhere yet could lead into the project as soon as somebody uses it.
    if ((await isLink(target)) === true) throw new Error(LINKED);
    const parent = path.dirname(target);
    return parent === target ? target : path.join(await realPlace(parent), path.basename(target));
}
export function lies(inner: string, outer: string): boolean {
    return inner === outer || inner.startsWith(outer + path.sep);
}

export function digestOf(files: Files): string {
    const hash = createHash('sha256');
    for (const name of [...files.keys()].toSorted())
        hash.update(JSON.stringify([name, files.get(name)]));
    return hash.digest('hex').slice(0, 24);
}

/**
 * The folder of one agent. Everything is read and written through it, because a link at any level
 * below `home` could lead into the project, where nothing may change.
 */
export class Enclosure {
    constructor(
        private readonly home: string,
        readonly root: string,
        private readonly modes: Modes = secret
    ) {}
    /** Real place of a name inside of the folder. Rejects when a link is on the way to it. */
    async path(...names: readonly string[]): Promise<string> {
        const target = path.join(this.root, ...names);
        if (!lies(target, this.root)) throw new Error(LINKED);
        let at = this.home;
        for (const part of path.relative(this.home, target).split(path.sep)) {
            at = path.join(at, part);
            const link = await isLink(at);
            if (link === null) break;
            if (link) throw new Error(LINKED);
        }
        return target;
    }
    async folder(name: string): Promise<string> {
        return makeFolder(await this.path(name), this.modes.folder);
    }
    async has(name: string): Promise<boolean> {
        return (await lstat(await this.path(name)).catch(missing)) !== null;
    }
    async text(name: string): Promise<string | undefined> {
        const found = await readFile(await this.path(name), 'utf8').catch(missing);
        return found ?? undefined;
    }
    async put(name: string, data: string | Uint8Array): Promise<void> {
        await replaceFile(await this.path(name), data, this.modes);
    }
    async drop(name: string): Promise<void> {
        await rm(await this.path(name), { recursive: true, force: true });
    }
    async move(from: string, to: string): Promise<void> {
        await rename(await this.path(from), await this.path(to));
    }

    /** Every file in a folder, relative to it and with forward slashes. */
    async names(name: string): Promise<readonly string[]> {
        const folder = await this.path(name);
        const found = await readdir(folder, { recursive: true, withFileTypes: true }).catch(
            missing
        );
        return (found ?? [])
            .filter((entry) => !entry.isDirectory())
            .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
            .map((file) => file.split(path.sep).join('/'))
            .toSorted();
    }
    /** Undefined when there is no folder. Rejects when it holds something that cannot be a part. */
    async version(name: string): Promise<Files | undefined> {
        const folder = await this.path(name);
        const names = await readdir(folder, { recursive: true }).catch(missing);
        if (!names) return undefined;
        const files = new Map<string, string>();
        for (const found of names.toSorted()) {
            const part = found.split(path.sep).join('/');
            const info = await lstat(path.join(folder, found));
            if (info.isDirectory() && /^(?:checks|lib)$/u.test(part)) continue;
            // Finder leaves this behind in every folder that somebody opens.
            if (path.basename(part) === '.DS_Store') continue;
            if (!info.isFile() || !versioned.test(part)) throw new Error('Agent draft invalid');
            files.set(part, await readFile(path.join(folder, found), 'utf8'));
        }
        return files;
    }
    async putVersion(name: string, files: Files): Promise<void> {
        await this.folder(name + '/checks');
        await this.folder(name + '/lib');
        for (const [file, text] of files) await this.put(`${name}/${file}`, text);
    }
}
