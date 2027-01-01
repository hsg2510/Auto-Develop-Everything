import path from 'node:path';
import { projectConfigSchema, type ProjectConfig } from '@ade/contracts';
import type { HiddenFile, ModuleFiles, ProjectSettingsPort } from '@ade/ports';
import { Enclosure, realPlace } from './files.js';
import { hiddenBy } from './git.js';

const FOLDER = '.ade';
const IGNORE = '.gitignore';

/** The folder of ADE inside of a project. Its files are shared through Git. */
export async function settingsOf(project: string): Promise<Enclosure> {
    const root = await realPlace(path.resolve(project));
    return new Enclosure(root, path.join(root, FOLDER), { file: 0o644, folder: 0o755 });
}
/** `qa/checks/a.mjs` can only be seen when both folders can. */
function steps(name: string): readonly string[] {
    const parts = name.split('/');
    return parts.map((_, at) => parts.slice(0, at + 1).join('/'));
}
function inFolder(name: string): string {
    return path.posix.join(FOLDER, name);
}
/** A checkout may have changed the ends of the lines. That is no reason to write a file. */
function sameText(one: string | undefined, other: string): boolean {
    return one?.replaceAll('\r\n', '\n') === other.replaceAll('\r\n', '\n');
}

export class ProjectSettings implements ProjectSettingsPort {
    async config(project: string): Promise<ProjectConfig | undefined> {
        const text = await this.text(project, 'config.json');
        if (text === undefined) return undefined;
        try {
            return projectConfigSchema.parse(JSON.parse(text));
        } catch {
            throw new Error('Project settings invalid');
        }
    }
    async text(project: string, name: string): Promise<string | undefined> {
        const own = await settingsOf(project);
        return own.text(name);
    }
    async isShared(project: string, name: string): Promise<boolean> {
        const own = await settingsOf(project);
        if (!(await own.has(name))) return false;
        const file = inFolder(name);
        return hiddenBy(path.dirname(own.root), [file])?.has(file) === false;
    }
    async write(project: string, files: ModuleFiles): Promise<void> {
        const own = await settingsOf(project);
        // Links are found before the first file is written.
        for (const name of files.keys()) await own.path(name);
        for (const [name, text] of files)
            if (!sameText(await own.text(name), text)) await own.put(name, text);
    }
    async show(project: string, names: readonly string[]): Promise<readonly HiddenFile[]> {
        const own = await settingsOf(project);
        const before = await own.text(IGNORE);
        const seen = await this.#seen(own);
        for (const step of new Set(names.flatMap((name) => steps(name))))
            await this.#reveal(own, step, names.includes(step));
        const after = await this.#seen(own);
        // Rules depend on each other. Nothing that a clone would have got may get lost, and
        // nothing that nobody has asked for may get into one.
        const lost = seen.some((name) => !after.includes(name));
        const exposed = after.some((name) => !seen.includes(name) && !names.includes(name));
        if (before !== undefined && (lost || exposed)) {
            await own.put(IGNORE, before);
            throw new Error('Project ignore rules unclear');
        }
        const root = path.dirname(own.root);
        return [
            ...(hiddenBy(
                root,
                names.map((name) => inFolder(name))
            )?.values() ?? []),
        ];
    }

    /** Files of the folder that Git does not leave out. */
    async #seen(own: Enclosure): Promise<readonly string[]> {
        const files = await own.names('.');
        const hidden = hiddenBy(
            path.dirname(own.root),
            files.map((name) => inFolder(name))
        );
        return hidden ? files.filter((name) => !hidden.has(inFolder(name))) : [];
    }
    /** Git judges a folder only by its name without a slash at the end. */
    async #reveal(own: Enclosure, step: string, isFile: boolean): Promise<void> {
        const hidden = hiddenBy(path.dirname(own.root), [inFolder(step)]);
        if (hidden === undefined) {
            // Outside of Git nobody can tell what the rules mean. One mention is enough.
            const known = ((await own.text(IGNORE)) ?? '').split(/\r?\n/u);
            if (isFile && !known.includes('!/' + step)) await this.#append(own, ['!/' + step]);
            return;
        }
        const rule = hidden.get(inFolder(step))?.rule ?? '';
        const [, source = ''] = /^(.*?):\d+:/u.exec(rule) ?? [];
        // Rules of the project itself are not for ADE to change.
        if (source !== inFolder(IGNORE) && !source.endsWith('/' + inFolder(IGNORE))) return;
        // The folder was closed, so nothing in it was shared. Wider exceptions of the project, such
        // as `!*.json`, must not reach into it now.
        const rules = isFile ? ['!/' + step] : [`!/${step}/`, `/${step}/*`];
        await this.#append(own, rules);
    }
    /** Adds rules. What the project has written stays as it is. */
    async #append(own: Enclosure, rules: readonly string[]): Promise<void> {
        const before = (await own.text(IGNORE)) ?? '';
        const newline = before.includes('\r\n') ? '\r\n' : '\n';
        const gap = before === '' || before.endsWith('\n') ? '' : newline;
        await own.put(IGNORE, before + gap + rules.map((rule) => rule + newline).join(''));
    }
}
