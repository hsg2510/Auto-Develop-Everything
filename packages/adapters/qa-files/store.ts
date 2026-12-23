import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import pathsUtil from 'node:path';

/** A link or a file stands where a folder or a file of the project must be. */
export class UnsafePath extends Error {
    constructor(readonly part: string) {
        super(`Unsafe path: ${part}`);
    }
}

export function hasCode(error: unknown, ...codes: readonly string[]): boolean {
    return (
        error instanceof Error &&
        'code' in error &&
        typeof error.code === 'string' &&
        codes.includes(error.code)
    );
}
export async function orMissing<T>(work: Promise<T>): Promise<T | undefined> {
    try {
        return await work;
    } catch (error) {
        if (hasCode(error, 'ENOENT')) return undefined;
        throw error;
    }
}

/** Undefined when a part is missing. Links are refused, because they may lead elsewhere. */
export async function findFolder(
    root: string,
    parts: readonly string[]
): Promise<string | undefined> {
    let path = root;
    for (const [index, segment] of parts.entries()) {
        path = pathsUtil.join(path, segment);
        const info = await orMissing(lstat(path));
        if (info === undefined) return undefined;
        if (!info.isDirectory()) throw new UnsafePath(parts.slice(0, index + 1).join('/'));
    }
    return path;
}
/** Creates one part after the other, so that nothing is created behind a link. */
export async function makeFolder(
    root: string,
    parts: readonly string[],
    mode = 0o777
): Promise<string> {
    for (const [index] of parts.entries()) {
        const known = parts.slice(0, index + 1);
        if ((await findFolder(root, known)) !== undefined) continue;
        await mkdir(pathsUtil.join(root, ...known), { recursive: true, mode });
    }
    return pathsUtil.join(root, ...parts);
}

/** Readers see the old or the new content, never a part. A link at the target is replaced. */
export async function replaceFile(
    path: string,
    data: string | Uint8Array,
    mode = 0o666
): Promise<void> {
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
        await writeFile(temp, data, { flag: 'wx', mode });
        await rename(temp, path);
    } finally {
        await rm(temp, { force: true });
    }
}
/** Undefined when there is no such file. */
export async function readOwn(path: string, part: string): Promise<string | undefined> {
    const info = await orMissing(lstat(path));
    if (info === undefined) return undefined;
    if (!info.isFile()) throw new UnsafePath(part);
    return readFile(path, 'utf8');
}
