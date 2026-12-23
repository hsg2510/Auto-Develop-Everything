import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import pathsUtil from 'node:path';
import { hasCode } from './store.js';
import { compare } from './text.js';

/** Both receive a path relative to the root, with `/` between the parts. */
export interface Wanted {
    readonly folder: (path: string) => boolean;
    readonly file: (path: string) => boolean;
}

// Another program may remove or lock a folder at any time.
async function entries(path: string): Promise<readonly Dirent[]> {
    try {
        return await readdir(path, { withFileTypes: true });
    } catch (error) {
        if (hasCode(error, 'ENOENT', 'EACCES', 'EPERM')) return [];
        throw error;
    }
}
async function collect(root: string, folder: string, wanted: Wanted): Promise<readonly string[]> {
    const found = await entries(pathsUtil.join(root, folder));
    const paths = await Promise.all(
        // Links are neither folders nor files here, so none is followed.
        found.map(async (entry): Promise<readonly string[]> => {
            const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
            if (entry.isDirectory()) return wanted.folder(path) ? collect(root, path, wanted) : [];
            return entry.isFile() && wanted.file(path) ? [path] : [];
        })
    );
    return paths.flat();
}
/** Files below a folder of the root, in the same order on every computer. */
export async function walk(
    root: string,
    folder: string,
    wanted: Wanted
): Promise<readonly string[]> {
    const paths = await collect(root, folder, wanted);
    return paths.toSorted(compare);
}

/** Keeps the number of open files small. Results keep the order of the items. */
export async function mapLimited<T, R>(
    items: readonly T[],
    limit: number,
    work: (item: T) => Promise<R>
): Promise<readonly R[]> {
    const results: R[] = [];
    const queue = items.entries();
    async function next(): Promise<void> {
        for (const [index, item] of queue) results[index] = await work(item);
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, next));
    return results;
}
