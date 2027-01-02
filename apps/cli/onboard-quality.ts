import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { outputs, prefix } from './quality-layout.js';
import { profile } from './quality-state.js';

export interface FrameworkUse {
    path: string;
    name: string;
}
/** Paths are relative to the project, use `/`, and are sorted. File contents are never returned. */
export interface QualityInspection {
    files: string[];
    /** Quality settings that are symbolic links. Their targets are not opened. */
    links: string[];
    /** Covers the path and bytes of `files` and the path and target name of `links`. */
    fingerprint: string;
    /** ADE manages the quality settings because the project has `.ade/quality.json`. */
    managed: boolean;
    sources: string[];
    tests: string[];
    frameworks: FrameworkUse[];
}
interface Entry {
    file: string;
    link: boolean;
}

const skippedFolders = new Set([
    ...outputs,
    '__pycache__',
    'site-packages',
    'venv',
    'htmlcov',
    'artifacts',
    'private',
    'personal',
    'secret',
    'secrets',
    'credentials',
    'media',
    'photos',
    'videos',
    'recordings',
    'screenshots',
    'uploads',
]);
// A nested checkout or a Python environment has its own settings.
const foreignMarkers = new Set(['.git', 'pyvenv.cfg']);

// Settings that often hold tokens, such as .npmrc, .yarnrc.yml and .env, are left out on purpose.
const qualityNames = [
    /^(?:package|package-lock|npm-shrinkwrap|lerna|nx|turbo|deno|biome|cypress)\.jsonc?$/u,
    /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|(?:yarn|bun|deno)\.lock|bun\.lockb)$/u,
    /^(?:.+\.)?[jt]sconfig.*\.json$/u,
    /^(?:eslint|prettier|stylelint|commitlint|lint-staged|knip)(?:\..+)?\.config\.[^.]+$/u,
    /^(?:vite|vitest|jest|playwright|cypress|karma|wdio|ava)(?:\..+)?\.(?:config|conf)\.[^.]+$/u,
    /^(?:vitest|jest)\.(?:workspace|projects|setup|preset)\.[^.]+$/u,
    /^\.(?:eslint|prettier|stylelint|lintstaged|commitlint|mocha|nyc|c8|oxlint|jshint)rc(?:\..+)?$/u,
    /^\.(?:eslint|prettier|stylelint)ignore$/u,
    /^\.(?:markdownlint|dependency-cruiser|jscpd|golangci|rubocop|swiftlint)(?:[.-].+)?$/u,
    /^\.(?:editorconfig|nvmrc|node-version|python-version|tool-versions|pre-commit-config\.ya?ml)$/u,
    /^(?:pyproject\.toml|setup\.(?:cfg|py)|tox\.ini|pytest\.ini|conftest\.py|noxfile\.py)$/u,
    /^(?:\.?ruff\.toml|\.?mypy\.ini|\.?pylintrc|pyrightconfig\.json)$/u,
    /^\.(?:flake8|coveragerc|isort\.cfg|bandit|style\.yapf)$/u,
    /^(?:requirements|constraints).*\.(?:txt|in)$/u,
    /^(?:(?:poetry|uv|pdm)\.lock|Pipfile(?:\.lock)?)$/u,
    /^(?:go\.(?:mod|sum|work)|Cargo\.(?:toml|lock)|\.?(?:rustfmt|clippy)\.toml)$/u,
    /^(?:pom\.xml|(?:build|settings)\.gradle(?:\.kts)?|checkstyle\.xml|detekt\.yml)$/u,
    /^(?:Gemfile(?:\.lock)?|composer\.(?:json|lock)|php(?:unit|stan)\..+)$/u,
    /^(?:Makefile|[Jj]ustfile)$/u,
];
const lintFolder = /^(?:eslint|stylelint|lint)(?:[-_].+)?$/u;
const lintConfig = /^(?:\.?(?:eslint|stylelint)[.-].+|\.(?:eslint|stylelint)rc\..+)\.[cm]?[jt]s$/u;
const script = /\.[cm]?[jt]s$/u;
const localImport = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'](\.{1,2}\/[^"'\n]+)["']/gu;

const code = /\.(?:[cm]?[jt]s|[jt]sx|vue|svelte|py|go|rs|rb|java|kt|php|cs)$/u;
const declaration = /\.d\.[cm]?ts$/u;
const testFolders = new Set(['__tests__', 'tests', 'test']);
const testFile =
    /\.(?:test|spec|cy|e2e-spec)\.[cm]?[jt]sx?$|^test_.+\.py$|_test\.(?:py|go)$|_spec\.rb$/u;

const dependencyGroups = new Set(['dependencies', 'devDependencies', 'peerDependencies']);
const nodeFrameworks = new Map([
    ['next', 'next'],
    ['react', 'react'],
    ['react-dom', 'react'],
    ['vue', 'vue'],
    ['nuxt', 'nuxt'],
    ['svelte', 'svelte'],
    ['@angular/core', 'angular'],
    ['express', 'express'],
    ['fastify', 'fastify'],
    ['@nestjs/core', 'nestjs'],
    ['koa', 'koa'],
    ['hono', 'hono'],
    ['vitest', 'vitest'],
    ['jest', 'jest'],
    ['mocha', 'mocha'],
    ['@playwright/test', 'playwright'],
    ['cypress', 'cypress'],
]);
const pythonManifest =
    /^(?:pyproject\.toml|Pipfile|setup\.(?:cfg|py)|requirements.*\.(?:txt|in))$/u;
const pythonFramework = /(?<![\w./-])(?:django|fastapi|flask|pytest)(?![\w./-])/giu;

function walk(root: string, folder = '.'): Entry[] {
    const items = fs.readdirSync(path.join(root, folder), { withFileTypes: true });
    if (folder !== '.' && items.some((item) => foreignMarkers.has(item.name))) return [];
    return items.flatMap((item): Entry[] => {
        const file = prefix(folder) + item.name;
        if (item.isSymbolicLink()) return [{ file, link: true }];
        if (item.isFile()) return [{ file, link: false }];
        const skip = item.name.startsWith('.') || skippedFolders.has(item.name.toLowerCase());
        return item.isDirectory() && !skip ? walk(root, file) : [];
    });
}

function isQuality(file: string): boolean {
    const folders = file.split('/');
    const name = folders.pop() ?? '';
    if (qualityNames.some((pattern) => pattern.test(name)) || lintConfig.test(name)) return true;
    return script.test(name) && folders.some((folder) => lintFolder.test(folder));
}

function read(root: string, file: string): string {
    return fs.readFileSync(path.join(root, file), 'utf8');
}

/** An import may omit the extension or name the compiled `.js` file of a TypeScript source. */
function candidates(target: string): string[] {
    const extensions = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.json'];
    return [
        target,
        target.replace(/js$/u, 'ts'),
        ...extensions.flatMap((extension) => [target + extension, target + '/index' + extension]),
    ];
}

/** Finds custom rules in any folder by following relative imports from the lint settings. */
function importedRules(root: string, files: ReadonlySet<string>): string[] {
    const found = new Set([...files].filter((file) => lintConfig.test(path.posix.basename(file))));
    // A Set also visits the items added during the loop.
    for (const file of found) {
        if (!script.test(file)) continue;
        for (const [, specifier = ''] of read(root, file).matchAll(localImport)) {
            const target = path.posix.join(path.posix.dirname(file), specifier);
            const match = candidates(target).find((item) => files.has(item));
            if (match !== undefined) found.add(match);
        }
    }
    return [...found];
}

function testRoot(folders: readonly string[], name: string): string | undefined {
    const e2e = folders.lastIndexOf('e2e');
    const end = e2e === -1 ? folders.findIndex((folder) => testFolders.has(folder)) : e2e;
    if (end !== -1) return folders.slice(0, end + 1).join('/');
    return testFile.test(name) ? folders.join('/') || '.' : undefined;
}

function sourceRoot(folders: readonly string[]): string {
    const src = folders.lastIndexOf('src');
    return folders.slice(0, src === -1 ? 2 : src + 1).join('/') || '.';
}

function codePaths(files: readonly string[]): Pick<QualityInspection, 'sources' | 'tests'> {
    const sources = new Set<string>();
    const tests = new Set<string>();
    for (const file of files) {
        if (!code.test(file) || declaration.test(file)) continue;
        const folders = file.split('/');
        const name = folders.pop() ?? '';
        const test = testRoot(folders, name);
        if (test === undefined) sources.add(sourceRoot(folders));
        else tests.add(test);
    }
    return { sources: [...sources].toSorted(), tests: [...tests].toSorted() };
}

/** A broken manifest is still protected by the fingerprint, so it only loses this analysis. */
function dependencies(text: string): string[] {
    try {
        const doc: unknown = JSON.parse(text);
        if (typeof doc !== 'object' || doc === null) return [];
        return Object.entries(doc)
            .filter(([key]) => dependencyGroups.has(key))
            .flatMap(([, value]: [string, unknown]) =>
                typeof value === 'object' && value !== null ? Object.keys(value) : []
            );
    } catch {
        return [];
    }
}

function frameworkNames(root: string, file: string): string[] {
    const name = path.posix.basename(file);
    if (name === 'package.json')
        return dependencies(read(root, file)).flatMap((item) => nodeFrameworks.get(item) ?? []);
    if (!pythonManifest.test(name)) return [];
    const text = read(root, file).replaceAll(/#.*$/gmu, '');
    return [...text.matchAll(pythonFramework)].map(([match]) => match.toLowerCase());
}

function frameworksIn(root: string, files: readonly string[]): FrameworkUse[] {
    const folders = new Map<string, Set<string>>();
    for (const file of files) {
        const folder = path.posix.dirname(file);
        const names = folders.get(folder) ?? new Set<string>();
        for (const name of frameworkNames(root, file)) names.add(name);
        folders.set(folder, names);
    }
    return [...folders.keys()]
        .toSorted()
        .flatMap((folder) =>
            [...(folders.get(folder) ?? [])].toSorted().map((name) => ({ path: folder, name }))
        );
}

function digest(data: string | Buffer): string {
    return createHash('sha256').update(data).digest('hex');
}

function fingerprintOf(root: string, files: readonly string[], links: readonly string[]): string {
    const records = [
        ...files.map((file) => ['file', file, digest(fs.readFileSync(path.join(root, file)))]),
        ...links.map((file) => ['link', file, digest(fs.readlinkSync(path.join(root, file)))]),
    ];
    return digest(JSON.stringify(records));
}

function hasProfile(root: string): boolean {
    const folder = fs.lstatSync(path.join(root, path.dirname(profile)), { throwIfNoEntry: false });
    if (folder?.isDirectory() !== true) return false;
    return fs.lstatSync(path.join(root, profile), { throwIfNoEntry: false })?.isFile() === true;
}

/** Reads the project only. Compare `fingerprint` before and after a change to prove preservation. */
export function inspectQuality(root: string): QualityInspection {
    const entries = walk(root);
    const regular = entries.filter((entry) => !entry.link).map((entry) => entry.file);
    const managed = hasProfile(root);
    const quality = new Set([
        ...regular.filter((file) => isQuality(file)),
        ...importedRules(root, new Set(regular)),
        ...(managed ? [profile] : []),
    ]);
    const files = [...quality].toSorted();
    const links = entries
        .filter((entry) => entry.link && isQuality(entry.file))
        .map((entry) => entry.file)
        .toSorted();
    return {
        files,
        links,
        fingerprint: fingerprintOf(root, files, links),
        managed,
        ...codePaths(regular.filter((file) => !quality.has(file))),
        frameworks: frameworksIn(root, files),
    };
}
