import fs from 'node:fs';
import { existing, InitError } from './init-files.js';
import { frameworkOf, type Framework } from './react-setup.js';

export const fields = ['source', 'react', 'unitTests', 'e2eTests', 'exclude'] as const;
export type Paths = Record<(typeof fields)[number], string[]>;
export type Layout = Paths & { next: string[]; vue: boolean };
export const outputs = [
    'node_modules',
    'dist',
    'build',
    'out',
    'coverage',
    'vendor',
    'target',
    'test-results',
    'playwright-report',
    'worktrees',
];
const unit = new Set(['__tests__', 'tests', 'test']);
const tools = new Set(['tools', 'scripts', 'testing', 'temp', 'benchmarks', 'config']);
const sourceFile = /\.(?:[cm]?[jt]s|[jt]sx|vue)$/u;
const test = /\.(?:test|spec|cy|e2e-spec)\.[cm]?[jt]sx?$/u;

function simpleName(part: string): boolean {
    return /^[\p{L}\p{N}@_-][\p{L}\p{N}_. -]*$/u.test(part) && !part.endsWith(' ');
}

export function directory(value: unknown): string {
    if (
        typeof value === 'string' &&
        (value === '.' || value.split('/').every((part) => simpleName(part)))
    )
        return value;
    throw new InitError('품질 검사 경로는 프로젝트 안의 상대 폴더명으로 지정하세요.');
}

function nestedFramework(folder: string) {
    const data = existing(folder + '/package.json');
    if (data === undefined) return;
    try {
        const doc: unknown = JSON.parse(data);
        if (doc === null || typeof doc !== 'object') return;
        return frameworkOf(
            ...Object.entries(doc)
                .filter(([key]) =>
                    ['dependencies', 'devDependencies', 'peerDependencies'].includes(key)
                )
                .map(([, value]: [string, unknown]) =>
                    value !== null && typeof value === 'object' ? { ...value } : {}
                )
        );
    } catch {
        throw new InitError(folder + '/package.json 형식을 확인하세요.');
    }
}

function sourceRoot(parts: string[]): string {
    const src = parts.lastIndexOf('src');
    if (src !== -1) return parts.slice(0, src + 1).join('/');
    // A Next.js route such as app/[slug] must not become a glob expression.
    const boundary = parts.findIndex((part) => !simpleName(part));
    const depth = boundary === -1 ? 2 : Math.min(2, boundary);
    return parts.slice(0, depth).join('/') || '.';
}

function product(parts: string[], name: string): boolean {
    return (
        !test.test(name) &&
        !parts.some((part) => tools.has(part)) &&
        !/\.config\.|\.d\.[cm]?ts$/u.test(name)
    );
}

function classify(paths: Paths, folder: string, name: string): void {
    const parts = folder === '.' ? [] : folder.split('/');
    const e2e = parts.lastIndexOf('e2e');
    if (e2e !== -1) {
        paths.e2eTests.push(parts.slice(0, e2e + 1).join('/'));
        return;
    }
    const index = parts.findIndex((item) => unit.has(item));
    if (index !== -1) {
        paths.unitTests.push(parts.slice(0, index + 1).join('/'));
        return;
    }
    if (!product(parts, name)) return;
    if (parts.length > 0 && !parts.includes('src') && fs.existsSync(folder + '/src')) return;
    paths.source.push(sourceRoot(parts));
}

function unique(paths: string[]): string[] {
    return [...new Set(paths)].toSorted().map((item) => directory(item));
}

type Language = 'ts' | 'js' | undefined;
export interface Analysis {
    language: Language;
    detected: Layout;
    layout: Layout;
}
function addFile(found: Layout, folder: string, name: string, current: Language): Language {
    classify(found, folder, name);
    if (name.endsWith('.vue')) found.vue = true;
    if (/\.d\.[cm]?ts$/u.test(name)) return current;
    return /\.(?:[cm]?ts|tsx|vue)$/u.test(name) ? 'ts' : (current ?? 'js');
}

function emptyLayout(): Layout {
    return {
        source: [],
        react: [],
        next: [],
        unitTests: [],
        e2eTests: [],
        exclude: [],
        vue: false,
    };
}

function skip(name: string): boolean {
    return name.startsWith('.') || outputs.includes(name);
}

export function analyze(overrides: Partial<Paths>, root: Framework | undefined): Analysis {
    const found = emptyLayout();
    const excluded = new Set(overrides.exclude);
    let language: Language;
    function scan(folder: string): void {
        const framework = folder === '.' ? root : nestedFramework(folder);
        if (framework !== undefined) found.react.push(folder);
        if (framework === 'next') found.next.push(folder);
        for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
            const name = item.name;
            if (skip(name)) continue;
            const file = prefix(folder) + name;
            if (excluded.has(file)) continue;
            if (item.isDirectory()) scan(file);
            else if (item.isFile() && sourceFile.test(name))
                language = addFile(found, folder, name, language);
        }
    }
    scan('.');
    const detected = normalize(found);
    return { language, detected, layout: { ...detected, ...overrides } };
}

function normalize(found: Layout): Layout {
    // The sample tests must not change the second scan.
    found.unitTests.push('tests');
    found.e2eTests.push('tests/e2e');
    for (const key of fields) found[key] = unique(found[key]);
    found.next = unique(found.next);
    return found;
}

export function prefix(folder: string): string {
    return folder === '.' ? '' : folder + '/';
}
export function ignored(layout: Layout): string[] {
    return [
        ...outputs.map((dir) => '**/' + dir + '/**'),
        '**/.*/**',
        ...layout.exclude.map((dir) => dir + '/**'),
    ];
}
