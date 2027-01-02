import { ignored, outputs, prefix, type Layout } from './quality-layout.js';

const typed = '*.{ts,tsx,mts,cts}';
function tree(dir: string): string {
    return prefix(dir) + '**/' + typed;
}

export function renderLint(text: string, layout: Layout): string {
    const products = layout.source.map((folder) => (folder === '.' ? typed : tree(folder)));
    const tests = [...layout.unitTests, ...layout.e2eTests].map((dir) => tree(dir));
    const values = {
        PRODUCTS: products,
        TEST_TREE: tests,
        IGNORES: ignored(layout),
        REACT_FILES: layout.react.map((dir) => tree(dir)),
    };
    for (const [key, value] of Object.entries(values)) {
        text = text.replaceAll('/* ' + key + ' */', () => JSON.stringify(value));
    }
    return text;
}

export function compilerPaths(layout: Layout, auxiliary: boolean): Record<string, string[]> {
    const patterns = ['ts', 'tsx', 'mts', 'cts'];
    const exclude = ignored(layout);
    if (!auxiliary) return { include: [...patterns, 'vue'].map((ext) => '**/*.' + ext), exclude };
    const folders = [...layout.unitTests, ...layout.e2eTests];
    const names = ['**/*.config', '**/*.test', '**/*.spec', '**/*.cy', '**/*.e2e-spec'];
    return {
        include: [...names, ...folders.map((dir) => prefix(dir) + '**/*')].flatMap((name) =>
            patterns.map((ext) => name + '.' + ext)
        ),
        exclude,
    };
}

export function prettierIgnore(layout: Layout): string {
    return [
        ...outputs.map((name) => name + '/'),
        '.*/',
        'next-env.d.ts',
        'docs/qa/',
        'docs/code-map.html',
        ...layout.exclude.map((dir) => '/' + dir + '/'),
        '',
    ].join('\n');
}

const literal = (value: string) => value.replaceAll('.', '[.]');

export function suiteConfig(template: string, layout: Layout): string {
    const e2e = layout.e2eTests.map((dir) => prefix(dir) + '**');
    const exclude = [...ignored(layout), ...e2e.map((dir) => dir + '/*')];
    const matches = layout.e2eTests.map(
        (dir) => literal(dir) + '/.+[.](?:test|spec|e2e-spec)[.](?:[cm]?[jt]s|[jt]sx)$'
    );
    const ignore = [
        '(?:.*/)?(?:[.][^/]+|' + outputs.join('|') + ')/',
        ...layout.exclude.map((dir) => literal(dir) + '/'),
    ];
    return template
        .replace('/* VITEST_EXCLUDE */', () => JSON.stringify(exclude))
        .replace('/* PLAYWRIGHT_IGNORE */', () => JSON.stringify(ignore))
        .replace('/* PLAYWRIGHT_MATCH */', () =>
            JSON.stringify(matches.length === 0 ? ['(?!)'] : matches)
        );
}
