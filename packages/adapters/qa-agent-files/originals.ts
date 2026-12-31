import path from 'node:path';
import type { HiddenFile, ModuleFiles, OriginalsPort } from '@ade/ports';
import { digestOf, Enclosure, realPlace, versioned } from './files.js';
import { hiddenBy } from './git.js';
import { MANIFEST, plainFiles, registrationIn } from './manifest.js';
import { settingsOf } from './settings.js';

const FOLDER = 'qa';
function at(name: string): string {
    return path.posix.join('.ade', FOLDER, name);
}

/** The checks that a project shares through Git. What Git leaves out is not one of them. */
export class ProjectOriginals implements OriginalsPort {
    async read(project: string): Promise<ModuleFiles | undefined> {
        const { own, names, hidden } = await this.#listed(project);
        // Without Git nobody has said which files are meant. Then the name decides.
        const shared = names.filter((name) =>
            hidden === undefined ? versioned.test(name) : !hidden.has(at(name))
        );
        if (!shared.includes(MANIFEST)) return undefined;
        const files = new Map<string, string>();
        for (const name of shared) {
            if (!versioned.test(name)) throw new Error('QA originals invalid');
            files.set(name, (await own.text(`${FOLDER}/${name}`)) ?? '');
        }
        return plainFiles(files);
    }
    async hidden(project: string): Promise<readonly HiddenFile[]> {
        const { hidden } = await this.#listed(project);
        return [...(hidden?.values() ?? [])];
    }
    async readAgent(folder: string): Promise<ModuleFiles> {
        const root = await realPlace(path.resolve(folder));
        const own = new Enclosure(path.dirname(root), root);
        const registration = await registrationIn(own);
        if (registration === undefined) {
            const files = await this.#modules(own);
            if (!files.has(MANIFEST)) throw new Error('Agent folder empty');
            return plainFiles(files);
        }
        const files = await own.version('versions/' + registration.id).catch(() => null);
        if (!files || digestOf(files) !== registration.id)
            throw new Error('QA agent files changed');
        return plainFiles(files);
    }
    async write(project: string, files: ModuleFiles): Promise<void> {
        const own = await settingsOf(project);
        const before = (await this.read(project)) ?? new Map<string, string>();
        for (const name of files.keys()) {
            const there = await own.text(`${FOLDER}/${name}`);
            // A file that Git leaves out may hold something that exists nowhere else.
            if (there !== undefined && !before.has(name) && there !== files.get(name))
                throw new Error('QA original hidden');
        }
        for (const [name, text] of files)
            if (before.get(name) !== text) await own.put(`${FOLDER}/${name}`, text);
        for (const name of before.keys()) if (!files.has(name)) await own.drop(`${FOLDER}/${name}`);
    }

    async #listed(project: string) {
        const own = await settingsOf(project);
        const found = await own.names(FOLDER);
        const names = found.filter((name) => /^(?:agent\.json|(?:checks|lib)\/.+)$/u.test(name));
        const files = names.map((name) => at(name));
        return { own, names, hidden: hiddenBy(path.dirname(own.root), files) };
    }
    /** A folder that only holds modules, such as a draft or the originals of another project. */
    async #modules(own: Enclosure): Promise<ModuleFiles> {
        const files = new Map<string, string>();
        for (const name of await own.names('.'))
            if (versioned.test(name)) files.set(name, (await own.text(name)) ?? '');
        return files;
    }
}
