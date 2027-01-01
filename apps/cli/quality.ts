import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { existing, InitError, type Change } from './init-files.js';
import { runners, testFiles, testScripts } from './test-setup.js';

type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';
type Manifest = Record<string, unknown>;
export interface ProjectTools {
    manager: Manager;
    typescript: boolean;
    scripts: readonly string[];
}
interface Setup {
    project?: ProjectTools;
    changes: Change[];
    browser: boolean;
    installer?: { manager: Manager; modernYarn: boolean };
}
const qualityTools = {
    typescript: '5.9.3',
    eslint: '10.17.0',
    'typescript-eslint': '8.58.0',
    'eslint-config-prettier': '10.1.8',
    prettier: '3.8.1',
};
const excluded = new Set([
    'node_modules',
    'dist',
    'build',
    'out',
    'coverage',
    'vendor',
    'target',
    'test-results',
    'playwright-report',
]);

function sourceLanguage(dir: string): 'ts' | 'js' | undefined {
    let found: 'js' | undefined;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || excluded.has(entry.name)) continue;
        if (entry.isDirectory()) {
            const nested = sourceLanguage(path.join(dir, entry.name));
            if (nested === 'ts') return nested;
            found ??= nested;
        } else if (entry.isFile()) {
            if (/\.(?:[cm]?ts|tsx)$/u.test(entry.name) && !/\.d\.[cm]?ts$/u.test(entry.name))
                return 'ts';
            if (/\.(?:[cm]?js|jsx)$/u.test(entry.name)) found = 'js';
        }
    }
    return found;
}

function object(value: unknown): Manifest {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new InitError('package.json의 객체 형식을 확인하세요.');
    return { ...value };
}

function parse(text: string | undefined): Manifest {
    if (text === undefined) return { private: true };
    try {
        return object(JSON.parse(text));
    } catch (error) {
        throw new InitError('package.json 형식을 확인하세요.', { cause: error });
    }
}

function managerFor(pkg: Manifest): Manager {
    const field = pkg['packageManager'];
    if (typeof field === 'string') {
        const name = field.split('@')[0];
        if (name === 'pnpm' || name === 'npm' || name === 'yarn' || name === 'bun') return name;
        throw new InitError('package.json의 packageManager를 확인하세요.');
    }
    if (fs.existsSync('pnpm-lock.yaml') || fs.existsSync('pnpm-workspace.yaml')) return 'pnpm';
    if (fs.existsSync('yarn.lock')) return 'yarn';
    if (fs.existsSync('bun.lock') || fs.existsSync('bun.lockb')) return 'bun';
    return 'npm';
}

function asset(name: string): string {
    return fs.readFileSync(new URL('./workflow/quality/' + name, import.meta.url), 'utf8');
}

function eslintMode(pkg: Manifest): 'flat' | 'legacy' | 'new' {
    const files = fs.readdirSync('.');
    if (files.some((name) => name.startsWith('eslint.config.'))) return 'flat';
    if (
        Object.hasOwn(pkg, 'eslintConfig') ||
        files.some((name) => /^\.eslintrc(?:\.|$)/u.test(name))
    )
        return 'legacy';
    return 'new';
}

function configs(
    pkg: Manifest,
    tsconfig: string | undefined,
    mode: ReturnType<typeof eslintMode>
): Change[] {
    const names = fs.readdirSync('.');
    const changes: Change[] = [];
    function create(file: string, text: string): void {
        changes.push({ file, text, action: 'created' });
    }
    if (tsconfig === undefined) create('tsconfig.json', asset('tsconfig.json'));
    if (mode === 'new') {
        if (tsconfig !== undefined && !names.includes('tsconfig.ade-tests.json')) {
            create('tsconfig.ade-tests.json', asset('tsconfig-tests.json'));
        }
        create('eslint.config.mjs', asset('eslint.txt'));
    }
    if (
        !Object.hasOwn(pkg, 'prettier') &&
        !names.some((name) => /^(?:prettier\.config\.|\.prettierrc(?:\.|$))/u.test(name))
    )
        create('.prettierrc', asset('prettier.json'));
    if (!names.includes('.prettierignore'))
        create(
            '.prettierignore',
            'node_modules/\ndist/\nbuild/\ncoverage/\n.ade/\ndocs/qa/\ndocs/code-map.html\n'
        );
    return changes;
}

function commands(manager: Manager, tsconfig: string | undefined, legacy: boolean): Manifest {
    const lint = legacy ? 'eslint . --ext .ts,.tsx,.mts,.cts' : 'eslint .';
    const files = '"**/*.{ts,tsx,mts,cts}" --no-error-on-unmatched-pattern';
    return {
        typecheck:
            tsconfig !== undefined && /"references"\s*:/u.test(tsconfig)
                ? 'tsc -b --pretty false'
                : 'tsc --noEmit',
        lint: lint + ' --max-warnings=0',
        'lint:fix': lint + ' --fix --max-warnings=0',
        format: 'prettier --write ' + files,
        'format:check': 'prettier --check ' + files,
        check: ['typecheck', 'lint', 'format:check']
            .map((name) => manager + ' run ' + name)
            .join(' && '),
    };
}

function manifestChange(pkg: Manifest, before: string | undefined): Change {
    const indent = before?.match(/\n([ \t]+)"/u)?.[1] ?? 4;
    const text = JSON.stringify(pkg, null, indent) + '\n';
    return {
        file: 'package.json',
        action: before === undefined ? 'created' : 'updated',
        text: before?.includes('\r\n') === true ? text.replaceAll('\n', '\r\n') : text,
    };
}

export function qualityPlan(): Setup {
    const before = existing('package.json');
    const pkg = parse(before);
    const deps = object(pkg['dependencies'] ?? {});
    const dev = object(pkg['devDependencies'] ?? {});
    const tsconfig = existing('tsconfig.json');
    const language =
        tsconfig !== undefined ||
        Object.hasOwn(dev, 'typescript') ||
        Object.hasOwn(deps, 'typescript')
            ? 'ts'
            : sourceLanguage('.');
    if (language === undefined && before === undefined) return { changes: [], browser: false };
    const typescript = language === 'ts';
    const manager = managerFor(pkg);
    const mode = eslintMode(pkg);
    const changes = testFiles(typescript);
    if (typescript) changes.push(...configs(pkg, tsconfig, mode));
    const scripts = object(pkg['scripts'] ?? {});
    const tools = typescript ? { ...runners, ...qualityTools } : runners;
    const added = addTools(tools, deps, dev, mode === 'legacy');
    const defaults = {
        ...testScripts(manager),
        ...(typescript ? commands(manager, tsconfig, mode === 'legacy') : {}),
    };
    if (added || Object.keys(defaults).some((key) => !Object.hasOwn(scripts, key))) {
        if (added) pkg['devDependencies'] = dev;
        pkg['scripts'] = { ...defaults, ...scripts };
        changes.push(manifestChange(pkg, before));
    }
    const project = {
        manager,
        typescript,
        scripts: Object.entries({ ...defaults, ...scripts })
            .filter(([, command]) => typeof command === 'string' && command.trim() !== '')
            .map(([name]) => name),
    };
    const missing = Object.keys(tools).some(
        (name) => !fs.existsSync(path.join('node_modules', name, 'package.json'))
    );
    if (!added && !missing) return { changes, project, browser: true };
    const field = pkg['packageManager'];
    const modernYarn =
        typeof field === 'string' ? /^yarn@(?!1\.)/u.test(field) : fs.existsSync('.yarnrc.yml');
    return { changes, project, browser: true, installer: { manager, modernYarn } };
}

function addTools(
    tools: Record<string, string>,
    deps: Manifest,
    dev: Manifest,
    legacy: boolean
): boolean {
    let added = false;
    for (const [name, version] of Object.entries(tools)) {
        if (Object.hasOwn(dev, name) || Object.hasOwn(deps, name)) continue;
        dev[name] = legacy && name === 'eslint' ? '8.57.1' : version;
        added = true;
    }
    return added;
}

export function installTools({ manager, modernYarn }: NonNullable<Setup['installer']>): void {
    const args = ['install', '--ignore-scripts'];
    if (manager === 'npm') args.push('--no-audit', '--no-fund');
    if (manager === 'pnpm') args.push('--no-frozen-lockfile');
    if (manager === 'yarn' && modernYarn) args.splice(1, 1, '--mode=skip-build');
    const result = spawnSync(manager, args, {
        stdio: ['ignore', 2, 2],
        shell: process.platform === 'win32',
    });
    if (result.status !== 0)
        throw new InitError(
            manager +
                ' install 실패. 설정 파일은 유지됩니다. 원인을 해결한 뒤 ade init을 다시 실행하세요.'
        );
}
