import fs from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import ts from 'typescript';

const rules: Record<string, string[]> = {
    contracts: ['zod'],
    knowledge: ['contracts'],
    exploration: ['contracts'],
    scenarios: ['contracts'],
    insight: ['contracts', 'scenarios'],
    source: ['contracts', 'scenarios'],
    quality: ['contracts'],
    ports: ['contracts'],
    analysis: ['ports', 'contracts', 'zod'],
    orchestration: [
        'ports',
        'contracts',
        'knowledge',
        'exploration',
        'scenarios',
        'source',
        'analysis',
        'zod',
    ],
    'use-cases': [
        'ports',
        'contracts',
        'exploration',
        'knowledge',
        'insight',
        'source',
        'orchestration',
        'zod',
    ],
    qa: ['ports', 'contracts', 'quality'],
    // Builds and runs the checks that were written for one project.
    'qa-agent': ['ports', 'contracts', 'quality', 'qa'],
    // Moves checks between a project, its agent and the version of ADE that it names.
    adoption: ['ports', 'contracts', 'quality'],
    'playwright-adapter': ['ports', 'contracts', 'playwright', 'zod'],
    // Prompts, answer contracts and isolation that every local model CLI shares.
    'model-cli': ['ports', 'contracts', 'zod'],
    'claude-cli': ['model-cli', 'zod'],
    'codex-cli': ['model-cli', 'zod'],
    // Reads the files of an approved project. It never runs them.
    'source-analyzer': ['ports', 'contracts', 'typescript'],
    'qa-browser': ['ports', 'contracts', 'playwright', 'zod'],
    'qa-files': ['ports', 'contracts'],
    // Keeps the agent of a project outside of it.
    'qa-agent-files': ['ports', 'contracts'],
    // The only place where generated code runs.
    'qa-sandbox': ['ports', 'contracts', 'zod'],
    // Installs versions of ADE and starts what a project has chosen.
    runtime: ['ports', 'contracts'],
    sqlite: ['contracts', 'ports', 'zod'],
    filesystem: ['contracts', 'ports'],
    reporting: ['contracts', 'ports'],
    sdk: ['contracts', 'ports'],
    bootstrap: [
        'contracts',
        'ports',
        'use-cases',
        'sdk',
        'analysis',
        'playwright-adapter',
        'claude-cli',
        'codex-cli',
        'sqlite',
        'filesystem',
        'source-analyzer',
        'reporting',
        'qa',
        'qa-browser',
        'qa-files',
        'qa-agent',
        'qa-agent-files',
        'qa-sandbox',
        'adoption',
        'runtime',
    ],
    // Built into files that run in a browser. It shares the wording of the reports.
    web: ['contracts', 'reporting', 'react', 'react-dom', 'react-dom/client', 'vite', 'zod'],
    server: ['contracts', 'sdk', 'web', 'zod'],
    cli: ['contracts', 'ports', 'bootstrap', 'server', 'commander'],
    'fixture-web': [],
    'fixture-source': ['react', 'react-dom', 'react-dom/client', 'vite'],
    evaluator: ['contracts'],
};
function check(condition: boolean, reason: string): asserts condition {
    if (!condition) throw new Error(reason);
}
// Copied into projects as the only file. It uses nothing but Node, and loads a version that is not
// a module of this workspace.
const standalone = 'packages/adapters/runtime/launcher.ts';
const roots = new Map<string, string>();
const files = new Set<string>();
const graph = new Map<string, string[]>();
const modules = new Map<string, string[]>();
function walk(dir: string): void {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', 'dist'].includes(f.name)) continue;
        const file = path.join(dir, f.name);
        if (f.isDirectory()) walk(file);
        if (/\.tsx?$/u.test(file) && !/\.test\.tsx?$/u.test(file)) files.add(file);
        if (f.name === 'package.json') {
            const data: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
            check(
                typeof data === 'object' &&
                    data !== null &&
                    'name' in data &&
                    typeof data.name === 'string',
                file
            );
            const key = data.name.replace(/^@ade\//u, '');
            check(Object.hasOwn(rules, key), key);
            roots.set(dir, key);
            const deps =
                'dependencies' in data &&
                typeof data.dependencies === 'object' &&
                data.dependencies !== null
                    ? Object.keys(data.dependencies)
                    : [];
            const imports = deps.map((name) => name.replace(/^@ade\//u, ''));
            check(
                imports.every((d) => rules[key]?.includes(d) === true),
                file
            );
            modules.set(
                key,
                imports.filter((d) => Object.hasOwn(rules, d))
            );
        }
    }
}
function dependencies(file: string): string[] {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    const names: string[] = [];
    function add(node: ts.Node | undefined): void {
        if (file === standalone && node && ts.isPropertyAccessExpression(node)) return;
        check(node !== undefined && ts.isStringLiteral(node), file + ' dynamic module');
        names.push(node.text);
    }
    function visit(node: ts.Node): void {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
            add(node.moduleSpecifier);
        if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
            add(node.argument.literal);
        if (
            ts.isCallExpression(node) &&
            (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
                node.expression.getText(source) === 'require')
        )
            add(node.arguments[0]);
        ts.forEachChild(node, visit);
    }
    visit(source);
    return names;
}
function inspect(file: string): void {
    const owner = [...roots].find(([dir]) => file.startsWith(dir + '/'));
    check(owner !== undefined, file);
    const [dir, key] = owner;
    const edges: string[] = [];
    for (const name of dependencies(file)) {
        const error = file + ' → ' + name;
        check(file !== standalone || isBuiltin(name), error);
        if (name.startsWith('.')) {
            const source = path.join(path.dirname(file), name).replace(/\.js$/u, '.ts');
            const target = files.has(source) ? source : source + 'x';
            check(target.startsWith(dir + '/') && files.has(target), error);
            edges.push(target);
        } else if (isBuiltin(name)) {
            if (['knowledge', 'exploration', 'scenarios', 'source', 'quality'].includes(key))
                check(name === 'node:crypto', error);
        } else {
            const target = name.replace(/^@ade\//u, '');
            check(rules[key]?.includes(target) === true, error);
            if (name.startsWith('@ade/')) {
                const pkg = [...roots].find(([, v]) => v === target);
                check(pkg !== undefined && modules.get(key)?.includes(target) === true, error);
                edges.push(pkg[0] + '/index.ts');
            }
        }
    }
    graph.set(file, edges);
}
function assertAcyclic(g: Map<string, string[]>): void {
    const done = new Set<string>();
    function visit(node: string, stack: string[]): void {
        if (done.has(node)) return;
        check(!stack.includes(node), 'Cycle ' + [...stack, node].join(' → '));
        for (const dep of g.get(node) ?? []) visit(dep, [...stack, node]);
        done.add(node);
    }
    for (const node of g.keys()) visit(node, []);
}
for (const dir of ['packages', 'apps', 'benchmarks']) walk(dir);
for (const file of files) inspect(file);
assertAcyclic(modules);
assertAcyclic(graph);
console.log('Checked', modules.size, 'workspaces and', graph.size, 'source modules.');
