import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import root from '../package.json' with { type: 'json' };
import cli from '../apps/cli/package.json' with { type: 'json' };
import browser from '../packages/adapters/playwright/package.json' with { type: 'json' };
import source from '../packages/adapters/source/package.json' with { type: 'json' };
import contracts from '../packages/contracts/package.json' with { type: 'json' };

const manifest = {
    name: root.name,
    version: root.version,
    engines: root.engines,
    private: true,
    type: 'module',
    bin: { ade: 'cli/index.js' },
    exports: { '.': { types: './index.d.ts', default: './index.js' } },
    dependencies: {
        commander: cli.dependencies.commander,
        playwright: browser.dependencies.playwright,
        typescript: source.dependencies.typescript,
        zod: contracts.dependencies.zod,
    },
};

const output = path.resolve(process.argv[2] ?? 'dist');
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ade-pack-'));
const copied = new Set<string>();

// Follow only modules reachable from the public entries, including lazy adapters and types.
function copyModule(folder: string, name: string, file: string): void {
    const target = path.join(stage, name, file);
    if (copied.has(target)) return;
    copied.add(target);
    const input = path.join(folder, 'dist', file);
    const text = fs.readFileSync(input, 'utf8');
    const tree = ts.createSourceFile(input, text, ts.ScriptTarget.Latest, true);
    const edits: { start: number; end: number; value: string }[] = [];
    function visit(node: ts.Node): void {
        if (ts.isStringLiteral(node) && isModulePath(node, tree)) {
            const spec = node.text;
            if (spec.startsWith('.')) {
                copyPair(folder, name, path.join(path.dirname(file), spec));
            } else if (spec.startsWith('@ade/')) {
                const dest = workspaceEntry(folder, spec);
                const value = path.relative(path.dirname(target), dest).split(path.sep).join('/');
                edits.push({
                    start: node.getStart(tree),
                    end: node.end,
                    value: JSON.stringify(value),
                });
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(tree);
    let result = text;
    for (const edit of edits.toReversed())
        result = result.slice(0, edit.start) + edit.value + result.slice(edit.end);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, result);
}

function isModulePath(node: ts.StringLiteral, tree: ts.SourceFile): boolean {
    const parent = node.parent;
    if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent))
        return parent.moduleSpecifier === node;
    if (ts.isLiteralTypeNode(parent)) return ts.isImportTypeNode(parent.parent);
    return (
        ts.isCallExpression(parent) &&
        (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
            parent.expression.getText(tree) === 'import.meta.resolve')
    );
}

function copyPair(folder: string, name: string, file: string): void {
    copyModule(folder, name, file);
    copyModule(folder, name, file.replace(/\.js$/u, '.d.ts'));
}

function workspaceEntry(folder: string, spec: string): string {
    if (spec === '@ade/web/app/index.html') return path.join(stage, 'web/app/index.html');
    const name = spec.slice('@ade/'.length);
    copyPair(fs.realpathSync(path.join(folder, 'node_modules', spec)), name, 'index.js');
    return path.join(stage, name, 'index.js');
}

function assemble(): void {
    copyPair('apps/cli', 'cli', 'index.js');
    fs.cpSync('apps/cli/dist/workflow', path.join(stage, 'cli/workflow'), { recursive: true });
    copyPair('packages/sdk', 'sdk', 'index.js');
    fs.copyFileSync('docs/consumer.md', path.join(stage, 'README.md'));
    fs.copyFileSync(
        '.agents/skills/ade-develop/assets/spec-template.md',
        path.join(stage, 'spec-template.md')
    );
    fs.chmodSync(path.join(stage, 'cli/index.js'), 0o755);
    fs.cpSync('apps/web/dist/app', path.join(stage, 'web/app'), { recursive: true });
    fs.accessSync(path.join(stage, 'web/app/index.html'));
    fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2));
    const entry = "export { createAgent, createQaAgent } from './bootstrap/index.js';\n";
    fs.writeFileSync(path.join(stage, 'index.js'), entry);
    fs.writeFileSync(
        path.join(stage, 'index.d.ts'),
        entry +
            "export type { AgentOptions, QaAgent, QaAgentOptions } from './bootstrap/index.js';\nexport type * from './sdk/index.js';\n"
    );
}

try {
    assemble();
    fs.mkdirSync(output, { recursive: true });
    execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', output], {
        cwd: stage,
    });
    console.log(path.join(output, manifest.name + '-' + manifest.version + '.tgz'));
} finally {
    fs.rmSync(stage, { recursive: true, force: true });
}
