import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import pathsUtil from 'node:path';
import { orMissing } from './store.js';
import { compare } from './text.js';
import { mapLimited, walk, type Wanted } from './walk.js';

export interface CodeState {
    readonly digest: string;
    readonly missing: readonly string[];
    readonly outside: readonly string[];
}
type Place = { readonly files: readonly string[] } | 'missing' | 'outside';

// `docs/qa` changes with every run and would make the results of that run out of date.
const skipped = /(?:^|\/)(?:node_modules|dist|\.git)$|^docs\/qa$/u;

const everything: Wanted = { folder: (path) => !skipped.test(path), file: () => true };

/** Remembers the files of one project, because several documents often name the same code. */
export class CodeDigests {
    readonly #files = new Map<string, Promise<string>>();
    /** The root must be a real path. */
    constructor(private readonly root: string) {}
    async of(paths: readonly string[]): Promise<CodeState> {
        const places = await Promise.all(
            paths.map(async (path) => ({ path, place: await this.#locate(path) }))
        );
        const files = places.flatMap(({ place }) => (typeof place === 'string' ? [] : place.files));
        const names = [...new Set(files)].toSorted(compare);
        const contents = await mapLimited(names, 32, (name) => this.#read(name));
        const hash = createHash('sha256');
        for (const [index, name] of names.entries())
            hash.update(`${name}\0${contents[index] ?? ''}\n`);
        const of = (kind: Place): readonly string[] =>
            places.filter(({ place }) => place === kind).map(({ path }) => path);
        return {
            digest: hash.digest('hex').slice(0, 24),
            missing: of('missing'),
            outside: of('outside'),
        };
    }
    #read(name: string): Promise<string> {
        const known = this.#files.get(name) ?? this.#hash(name);
        this.#files.set(name, known);
        return known;
    }
    async #hash(name: string): Promise<string> {
        const data = await orMissing(readFile(pathsUtil.join(this.root, name)));
        return data === undefined ? '' : createHash('sha256').update(data).digest('hex');
    }
    async #locate(path: string): Promise<Place> {
        const target = pathsUtil.resolve(this.root, path);
        if (pathsUtil.isAbsolute(path) || !this.#within(target)) return 'outside';
        const real = await orMissing(realpath(target));
        if (real === undefined) return 'missing';
        // A link inside of the project may point out of it.
        if (!this.#within(real)) return 'outside';
        const name = pathsUtil.relative(this.root, real).split(pathsUtil.sep).join('/');
        const info = await stat(real);
        if (info.isFile()) return { files: [name] };
        if (!info.isDirectory()) return 'missing';
        return { files: await walk(this.root, name, everything) };
    }
    #within(path: string): boolean {
        return path === this.root || path.startsWith(this.root + pathsUtil.sep);
    }
}
