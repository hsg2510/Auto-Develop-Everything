import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { existing, InitError, type Change } from './init-files.js';
import { directory, fields, type Layout, type Paths } from './quality-layout.js';

export const profile = '.ade/quality.json';

function digest(text: string): string {
    return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
}

function record(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new InitError(profile + ' 형식을 확인하세요.');
    return { ...value };
}
function read(text: string) {
    try {
        const data: unknown = JSON.parse(text);
        const doc = record(data);
        if (doc['version'] !== 1) throw new Error('Invalid quality profile version');
        return { managed: record(doc['managed']), overrides: record(doc['overrides']) };
    } catch {
        throw new InitError(profile + ' 버전과 형식을 확인하세요.');
    }
}
function selected(value: unknown): string {
    const path = directory(value);
    let name = '';
    for (const part of path.split('/')) {
        name = name === '' ? part : name + '/' + part;
        const stat = fs.lstatSync(name, { throwIfNoEntry: false });
        if (!stat) break;
        if (!stat.isDirectory())
            throw new InitError(profile + ' 경로는 링크가 아닌 폴더여야 합니다. ' + name);
    }
    return path;
}
function choices(values: Record<string, unknown>): Partial<Paths> {
    const result: Partial<Paths> = {};
    for (const name of Object.keys(values)) {
        const key = fields.find((k) => name === k);
        const dirs: unknown = values[name];
        if (!key || !Array.isArray(dirs))
            throw new InitError(profile + ' overrides 항목을 확인하세요.');
        const paths = dirs.map((item: unknown) => selected(item));
        if ((key === 'exclude' || key === 'e2eTests') && paths.includes('.'))
            throw new InitError('전체 프로젝트를 제외하거나 E2E 전용으로 지정할 수 없습니다.');
        result[key] = [...new Set(paths)].toSorted();
    }
    return result;
}

/** File names are chosen by ADE, never by reading keys from the project. */
export class QualityState {
    readonly before = existing(profile);
    readonly managed: Record<string, unknown>;
    readonly overrides: Partial<Paths>;
    readonly manual = new Set<string>();

    constructor() {
        const state =
            this.before === undefined ? { managed: {}, overrides: {} } : read(this.before);
        this.managed = state.managed;
        this.overrides = choices(state.overrides);
    }

    owns(file: string): boolean {
        return Object.hasOwn(this.managed, file);
    }

    /** A changed template is safe to update only when the local copy is untouched. */
    userFile(file: string): string | undefined {
        const text = existing(file);
        if (text === undefined) return;
        if (!this.owns(file)) {
            this.manual.add(file);
            return text;
        }
        if (this.managed[file] !== digest(text))
            throw new InitError(
                file +
                    '에 직접 수정한 내용이 있습니다. 보존하려면 ' +
                    profile +
                    '의 managed에서 해당 항목을 제거하고 직접 이관하세요.'
            );
        return;
    }

    updateScripts(scripts: Record<string, unknown>, defaults: Record<string, unknown>): boolean {
        let changed = false;
        for (const [name, next] of Object.entries(defaults)) {
            const key = 'scripts.' + name;
            const before = scripts[name];
            if (typeof next !== 'string') continue;
            if (
                before !== undefined &&
                (typeof before !== 'string' || this.managed[key] !== digest(before))
            ) {
                this.manual.add(key);
                continue;
            }
            if (before !== next) changed = true;
            scripts[name] = next;
            this.managed[key] = digest(next);
        }
        return changed;
    }

    track(changes: Change[], detected: Layout): void {
        for (const change of changes) {
            if (change.file === 'package.json' || change.file.startsWith('tests/')) continue;
            this.managed[change.file] = digest(change.text);
            change.action = action(existing(change.file), change.text);
        }
        const text =
            JSON.stringify(
                { version: 1, detected, overrides: this.overrides, managed: this.managed },
                null,
                4
            ) + '\n';
        changes.push({ file: profile, action: action(this.before, text), text });
    }
}

function action(before: string | undefined, text: string): Change['action'] {
    if (before === undefined) return 'created';
    return digest(before) === digest(text) ? 'unchanged' : 'updated';
}
