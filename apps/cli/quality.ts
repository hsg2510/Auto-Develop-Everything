import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { existing, InitError, type Change } from './init-files.js';
import {
    eslintText,
    frameworkOf,
    isGeneratedEslint,
    reactTools,
    supportsFlatHooks,
    warnKeptSettings,
    type Framework,
} from './react-setup.js';
import { analyze, type Analysis, type Layout } from './quality-layout.js';
import { compilerPaths, prettierIgnore, renderLint } from './quality-render.js';
import { QualityState, profile } from './quality-state.js';
import { runners, testFiles, testScripts } from './test-setup.js';

type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';
type Manifest = Record<string, unknown>;
export interface ProjectTools {
    manager: Manager;
    typescript: boolean;
    scripts: readonly string[];
}
interface Setup {
    manual?: string[];
    analysis?: Analysis;
    project?: ProjectTools;
    changes: Change[];
    browser: boolean;
    installer?: { manager: Manager; modernYarn: boolean };
}
const qualityTools = {
    '@types/node': '22.20.8',
    typescript: '5.9.3',
    eslint: '10.17.0',
    'typescript-eslint': '8.77.0',
    'eslint-config-prettier': '10.2.0',
    prettier: '3.8.1',
};
const lintPlugins = {
    '@eslint/config-helpers': '0.7.0',
    'eslint-plugin-unicorn': '64.0.0',
    'eslint-plugin-vue': '10.14.0',
    'vue-eslint-parser': '10.5.1',
};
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
    return managerFromFiles();
}

function managerFromFiles(): Manager {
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

// Use the lower bound for simple version ranges. A workspace alias may point to an older compiler.
function supportsSideEffectImports(version: unknown): boolean {
    if (typeof version !== 'string' || version.includes('||')) return false;
    const match = /^[\s^~>=v]*(\d+)(?:\.(\d+))?/u.exec(version);
    const major = Number(match?.[1]);
    return major > 5 || (major === 5 && Number(match?.[2]) >= 6);
}

function compilerConfig(name: string, input: ProjectInput, framework?: Framework): string {
    const template = object(JSON.parse(asset(name)));
    const options = object(template['compilerOptions']);
    if (!supportsSideEffectImports(compilerVersion(input))) {
        delete options['noUncheckedSideEffectImports'];
        console.error(
            'ade: TypeScript 5.6 이상인지 확인할 수 없어 ' +
                name +
                '에서 noUncheckedSideEffectImports를 생략합니다.'
        );
    }
    if (framework) options['jsx'] = 'react-jsx';
    if (framework === 'next') options['plugins'] = [{ name: 'next' }];
    return (
        JSON.stringify(
            {
                ...template,
                ...compilerPaths(input.layout, name === 'tsconfig-tests.json'),
                compilerOptions: options,
            },
            null,
            4
        ) + '\n'
    );
}

function auxiliary(state: QualityState): string {
    const file = 'tsconfig.ade-tests.json';
    if (state.userFile(file) === undefined) return file;
    const fallback = 'tsconfig.ade-tests-managed.json';
    if (state.userFile(fallback) !== undefined)
        throw new InitError(
            fallback + ' 파일이 이미 있습니다. 테스트 타입 검사 범위를 직접 확인하세요.'
        );
    return fallback;
}

function configs(
    input: ProjectInput,
    eslint: string | undefined,
    framework: Framework | undefined
): Change[] {
    const { tsconfig, state, layout, pkg } = input;
    const changes: Change[] = [];
    function create(file: string, text: string): void {
        changes.push({ file, text, action: 'created' });
    }
    if (tsconfig === undefined)
        create('tsconfig.json', compilerConfig('tsconfig.json', input, framework));
    else create(auxiliary(state), compilerConfig('tsconfig-tests.json', input, framework));
    if (eslint !== undefined) create('eslint.config.mjs', eslint);
    const custom =
        Object.hasOwn(pkg, 'prettier') ||
        fs.readdirSync('.').some((name) => /^(?:prettier\.config\.|\.prettierrc\.)/u.test(name));
    if (!custom && state.userFile('.prettierrc') === undefined)
        create('.prettierrc', asset('prettier.json'));
    if (state.userFile('.prettierignore') === undefined)
        create('.prettierignore', prettierIgnore(layout));
    return changes;
}

function compilerFor({ layout, dev, deps }: ProjectInput): string {
    const vue = layout.vue && (Object.hasOwn(dev, 'vue-tsc') || Object.hasOwn(deps, 'vue-tsc'));
    if (layout.vue && !vue) console.error('ade: Vue SFC의 타입 검사는 vue-tsc 설정을 확인하세요.');
    return vue ? 'vue-tsc' : 'tsc';
}
function commands(input: ProjectInput, legacy: boolean): Manifest {
    const { manager, tsconfig, layout } = input;
    const lint = legacy ? 'eslint . --ext .ts,.tsx,.mts,.cts' : 'eslint .';
    const files =
        '"**/*.{ts,tsx,mts,cts' + (layout.vue ? ',vue' : '') + '}" --no-error-on-unmatched-pattern';
    const compiler = compilerFor(input);
    const main =
        tsconfig !== undefined && /"references"\s*:/u.test(tsconfig)
            ? ' -b --pretty false'
            : ' --noEmit';
    return {
        typecheck:
            compiler +
            main +
            (tsconfig === undefined ? '' : ' && tsc --noEmit -p ' + auxiliary(input.state)),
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

interface ProjectInput {
    state: QualityState;
    layout: Layout;
    samples: boolean;
    pkg: Manifest;
    deps: Manifest;
    dev: Manifest;
    tsconfig: string | undefined;
    manager: Manager;
    typescript: boolean;
}

function compilerVersion({ dev, deps }: ProjectInput): unknown {
    return dev['typescript'] ?? deps['typescript'] ?? qualityTools.typescript;
}

function plugins(ownEslint: boolean, framework: Framework | undefined) {
    if (!ownEslint) return {};
    return { ...lintPlugins, ...(framework === undefined ? {} : reactTools) };
}

function frameworkFor(layout: Layout): Framework | undefined {
    if (layout.react.length === 0) return;
    return layout.next.length === 0 ? 'react' : 'next';
}

function lintSettings(input: ProjectInput, mode: ReturnType<typeof eslintMode>) {
    const { deps, dev, layout, state, tsconfig } = input;
    const framework = frameworkFor(layout);
    const hooks = framework !== undefined && supportsFlatHooks(deps, dev);
    const text = renderLint(eslintText(asset('eslint.txt'), hooks), layout);
    const file = 'eslint.config.mjs';
    const owned = state.owns(file);
    if (owned) state.userFile(file);
    const generate = mode === 'new' || (mode === 'flat' && owned);
    const ownEslint = generate || (mode === 'flat' && isGeneratedEslint(text));
    if (!generate) state.manual.add('ESLint');
    return { lint: { framework, tsconfig, ownEslint, hooks }, eslint: generate ? text : undefined };
}

function settings(input: ProjectInput) {
    const mode = eslintMode(input.pkg);
    const legacy = mode === 'legacy';
    const checks: Manifest = input.typescript ? commands(input, legacy) : {};
    if (!input.typescript) return { tools: runners, checks, changes: [], legacy };
    const { lint, eslint } = lintSettings(input, mode);
    return {
        legacy,
        checks,
        changes: configs(input, eslint, lint.framework),
        tools: { ...runners, ...qualityTools, ...plugins(lint.ownEslint, lint.framework) },
        lint,
    };
}

function warnKept(plan: ReturnType<typeof settings>, scripts: Manifest): void {
    const { lint, checks } = plan;
    if (!lint) return;
    const { framework, tsconfig, ownEslint, hooks } = lint;
    if (framework !== undefined)
        warnKeptSettings({
            framework,
            tsconfig,
            ownEslint,
            hooks,
            scripts: ['typecheck', 'lint', 'format:check', 'check'].filter(
                (name) => Object.hasOwn(scripts, name) && scripts[name] !== checks[name]
            ),
        });
    else if (!ownEslint)
        console.error(
            'ade: 기존 ESLint 설정을 유지했습니다. 타입 기반 규칙과 Unicorn, Vue, 클래스 줄 수 검사가 필요한 파일에 적용되는지 확인하세요.'
        );
}

function installer(
    pkg: Manifest,
    manager: Manager,
    added: boolean,
    tools: Manifest
): Pick<Setup, 'installer'> {
    const missing = Object.keys(tools).some(
        (name) => !fs.existsSync(path.join('node_modules', name, 'package.json'))
    );
    if (!added && !missing) return {};
    const field = pkg['packageManager'];
    const modernYarn =
        typeof field === 'string' ? /^yarn@(?!1\.)/u.test(field) : fs.existsSync('.yarnrc.yml');
    return { installer: { manager, modernYarn } };
}

function suiteScripts(manager: Manager, changes: Change[]): Manifest {
    const manual = !changes.some(({ file }) => file.startsWith('vitest.config.'));
    return testScripts(manager, manual);
}

function planTools(input: ProjectInput, before: string | undefined): Setup {
    const { pkg, dev, deps, typescript, manager } = input;
    const plan = settings(input);
    const changes = [
        ...testFiles(typescript, input.layout, input.state, input.samples),
        ...plan.changes,
    ];
    const scripts = object(pkg['scripts'] ?? {});
    const added = addTools(plan.tools, deps, dev, plan.legacy);
    const defaults = { ...suiteScripts(manager, changes), ...plan.checks };
    if (input.state.updateScripts(scripts, defaults) || added) {
        if (added) pkg['devDependencies'] = dev;
        pkg['scripts'] = scripts;
        changes.push(manifestChange(pkg, before));
    }
    warnKept(plan, scripts);
    return {
        changes,
        browser: true,
        ...installer(pkg, manager, added, plan.tools),
        project: {
            manager,
            typescript,
            scripts: Object.entries(scripts)
                .filter(([, command]) => typeof command === 'string' && command.trim() !== '')
                .map(([name]) => name),
        },
    };
}

function inspect(pkg: Manifest, state: QualityState) {
    const deps = object(pkg['dependencies'] ?? {});
    const dev = object(pkg['devDependencies'] ?? {});
    const analysis = analyze(
        state.overrides,
        frameworkOf(deps, dev, object(pkg['peerDependencies'] ?? {}))
    );
    const tsconfig = state.userFile('tsconfig.json');
    const typescript =
        analysis.language === 'ts' ||
        tsconfig !== undefined ||
        Object.hasOwn(dev, 'typescript') ||
        Object.hasOwn(deps, 'typescript');
    return { deps, dev, analysis, tsconfig, typescript };
}

export function qualityPlan(samples = true): Setup {
    const state = new QualityState();
    if (!samples && state.before === undefined)
        throw new InitError(
            profile + '이 없습니다. 기존 프로젝트는 설정 범위를 수동으로 확인하세요.'
        );
    const before = existing('package.json');
    const pkg = parse(before);
    const { deps, dev, analysis, tsconfig, typescript } = inspect(pkg, state);
    const { language, detected, layout } = analysis;
    if (!typescript && language === undefined && before === undefined)
        return { changes: [], browser: false };
    const result = planTools(
        { pkg, deps, dev, tsconfig, typescript, manager: managerFor(pkg), state, layout, samples },
        before
    );
    state.track(result.changes, detected);
    return { ...result, analysis, manual: [...state.manual] };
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
