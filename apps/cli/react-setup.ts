import fs from 'node:fs';

type Values = Readonly<Record<string, unknown>>;
export type Framework = 'react' | 'next';

const plugin = 'eslint-plugin-react-hooks';
export const reactTools = { [plugin]: '7.1.1' };

/** Reads declarations only. TSX alone may belong to another JSX implementation. */
export function frameworkOf(...groups: readonly Values[]): Framework | undefined {
    const declares = (name: string): boolean => groups.some((group) => Object.hasOwn(group, name));
    if (declares('next')) return 'next';
    return declares('react') || declares('react-dom') ? 'react' : undefined;
}

/** Older plugins have no `configs.flat`, so loading it would break every lint run. */
export function supportsFlatHooks(deps: Values, dev: Values): boolean {
    const version = dev[plugin] ?? deps[plugin] ?? reactTools[plugin];
    const major = typeof version === 'string' ? /^[\s^~>=v]*(\d+)/u.exec(version)?.[1] : undefined;
    return Number(major) >= 7;
}

export function eslintText(template: string, hooks: boolean): string {
    return template
        .replaceAll('\r\n', '\n')
        .replace('// ADE_REACT_IMPORT\n', hooks ? `import reactHooks from '${plugin}';\n` : '')
        .replace(
            '    // ADE_REACT_RULES\n',
            hooks
                ? '    { ...reactHooks.configs.flat.recommended, files: /* REACT_FILES */ },\n'
                : ''
        );
}

/** An interrupted init leaves our config behind without its plugin. Links are never ours. */
export function isGeneratedEslint(text: string): boolean {
    const file = 'eslint.config.mjs';
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() !== true) return false;
    return fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === text;
}

/** Returns undefined when this file alone does not settle the option. */
function jsxOf(tsconfig: string): unknown {
    // Strings are matched first, since globs contain `/*`.
    const json = tsconfig
        .replace(/^\uFEFF/u, '')
        .replaceAll(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//gu, '$1')
        .replaceAll(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/gu, '$1');
    try {
        const config: unknown = JSON.parse(json);
        if (typeof config !== 'object' || config === null || !('compilerOptions' in config))
            return undefined;
        const options = config.compilerOptions;
        return typeof options === 'object' && options !== null && 'jsx' in options
            ? options.jsx
            : undefined;
    } catch {
        return undefined;
    }
}

interface Kept {
    framework: Framework;
    /** Undefined when init writes the file itself. */
    tsconfig: string | undefined;
    ownEslint: boolean;
    hooks: boolean;
    /** Names of check scripts that differ from ours. */
    scripts: readonly string[];
}

/** Explains what init kept, because kept settings may not apply the React checks. */
export function warnKeptSettings({ framework, tsconfig, ownEslint, hooks, scripts }: Kept): void {
    const notes: string[] = [];
    if (!ownEslint)
        notes.push(
            `기존 ESLint 설정을 유지했습니다. React Hooks 규칙(${plugin})이 적용되는지 확인하세요.`
        );
    else if (!hooks)
        notes.push(
            `기존 ${plugin} 버전을 유지했습니다. 7 이상인지 확인할 수 없어 ADE의 ESLint 설정에 React Hooks 규칙을 넣지 않았습니다. 플러그인을 7 이상으로 올린 뒤 eslint.config.mjs에 규칙을 추가하세요.`
        );
    // Next.js 15 and earlier rewrite the option to preserve.
    const expected: unknown[] = framework === 'next' ? ['react-jsx', 'preserve'] : ['react-jsx'];
    if (tsconfig !== undefined && !expected.includes(jsxOf(tsconfig)))
        notes.push(
            '기존 tsconfig.json을 유지했습니다. jsx 옵션이 react-jsx인지 확인할 수 없거나 다른 값입니다. 상속하거나 참조하는 설정을 포함해 React JSX 처리 방식을 확인하세요.'
        );
    if (scripts.length > 0)
        notes.push(
            `기존 스크립트(${scripts.join(', ')})를 유지했습니다. 타입 검사, 린트, 형식 검사가 모두 실행되는지 확인하세요.`
        );
    for (const note of notes) console.error('ade: ' + note);
}
