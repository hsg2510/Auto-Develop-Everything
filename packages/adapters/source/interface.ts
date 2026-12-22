import ts from 'typescript';
import type { SourceFact } from '@ade/contracts';
import { Conditions } from './conditions.js';
import { Scope } from './controls.js';
import { isElement } from './elements.js';
import { emptyContext, PageSet } from './pages.js';
import type { Code } from './program.js';
import type { Context } from './context.js';
import { Resolver } from './resolver.js';
import { RouteReader, type Entry } from './routes.js';
import { bare, calleeName, Env, nowhere, type Value } from './values.js';

const starters = new Set(['render', 'hydrate', 'hydrateRoot']);
function contextOf(): Context {
    return { ...emptyContext, env: new Env(nowhere), scope: new Scope() };
}
/** Finds where the user interface starts and what it can show from there. */
export class InterfaceReader {
    readonly #resolver: Resolver;
    readonly #conditions: Conditions;
    constructor(private readonly code: Code) {
        this.#resolver = new Resolver(code);
        this.#conditions = new Conditions(this.#resolver);
    }
    read(): readonly SourceFact[] {
        const roots = this.#roots();
        const facts = roots.flatMap((root) => this.#start(root));
        return [...facts, ...this.#files()];
    }
    /** `createRoot(element).render(<App />)` */
    #roots(): readonly Value[] {
        const calls = this.code.all(this.code.files, (node) => ts.isCallExpression(node));
        return calls
            .filter((call) => starters.has(calleeName(call)))
            .flatMap(({ arguments: values }) =>
                values
                    .filter((node) => isElement(bare(node)) || ts.isJsxFragment(bare(node)))
                    .map((node): Value => ({ kind: 'code', node, env: nowhere }))
            );
    }
    #start(root: Value): readonly SourceFact[] {
        const pages = this.#pages();
        const { renderer } = pages;
        const ctx = contextOf();
        renderer.visit(root, ctx);
        if (renderer.leaves.length === 0) renderer.table(this.#tables(), ctx);
        // An interface without any address of its own is one page.
        if (renderer.leaves.length === 0) {
            const node = root.kind === 'code' ? root.node : undefined;
            if (node) renderer.leaves.push({ path: '/', node, needs: [], guards: { terms: [] } });
            ctx.scope.add('/');
        }
        return pages.facts();
    }
    #pages(): PageSet {
        return new PageSet(this.code, this.#resolver, this.#conditions);
    }
    /** Lists of pages for a router that the project has written itself. */
    #tables(): readonly Entry[] {
        const reader = new RouteReader(this.#resolver, this.#conditions);
        const tables = this.code.all(
            this.code.files,
            (node): node is ts.ArrayLiteralExpression | ts.ObjectLiteralExpression => {
                const variable = node.parent as ts.Node | undefined;
                const holder = variable && holderOf(variable);
                const list =
                    ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node);
                return list && holder !== undefined && ts.isVariableDeclaration(holder);
            }
        );
        return tables.flatMap((node) => reader.records({ kind: 'code', node, env: nowhere }));
    }

    /** Pages of a framework that gives every file its address. */
    #files(): readonly SourceFact[] {
        const pages = this.#pages();
        const ctx = contextOf();
        const known = new Map(this.code.files.map((file) => [this.code.nameOf(file), file]));
        for (const [name, file] of known) {
            const path = addressOfFile(name);
            const content = path === undefined ? undefined : this.#exported(file);
            if (path === undefined || !content) continue;
            const around = layoutsOf(name).flatMap((layout) => known.get(layout) ?? []);
            const entry: Entry = { ...blankEntry(file), path, content };
            const layouts = around.flatMap((layout) => {
                const value = this.#exported(layout);
                return value ? [{ ...blankEntry(layout), content: value }] : [];
            });
            let nested = entry;
            for (const layout of layouts) nested = { ...layout, children: [nested] };
            pages.renderer.table([nested], ctx);
        }
        return pages.renderer.leaves.length > 0 ? pages.facts() : [];
    }
    #exported(file: ts.SourceFile): Value | undefined {
        const module = this.code.checker.getSymbolAtLocation(file);
        const list = module ? this.code.checker.getExportsOfModule(module) : [];
        const found = list.find(({ name }) => name === 'default');
        const alias = found !== undefined && (found.flags & ts.SymbolFlags.Alias) !== 0;
        const symbol = alias ? this.code.checker.getAliasedSymbol(found) : found;
        const value = symbol && this.#resolver.declared(symbol, nowhere);
        return value && this.#resolver.resolve(value);
    }
}
function blankEntry(node: ts.Node): Entry {
    return {
        path: undefined,
        node,
        content: undefined,
        component: true,
        children: [],
        when: [],
        needs: [],
    };
}
function holderOf(node: ts.Node): ts.Node {
    const wrapped =
        ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isParenthesizedExpression(node);
    return wrapped ? holderOf(node.parent) : node;
}
function segmentOf(part: string): string {
    if (/^\[\[?\.\.\./u.test(part)) return '*';
    return part.replace(/^\[(.+)\]$/u, ':$1');
}
/** `app/plans/[id]/page.tsx` and `pages/plans/[id].tsx` */
function addressOfFile(name: string): string | undefined {
    const app = /(?:^|\/)app\/(.*?)\/?page\.[jt]sx$/u.exec(name)?.[1];
    const page = /(?:^|\/)pages\/(?!api\/|_)(.*)\.[jt]sx$/u.exec(name)?.[1];
    // Many projects keep components in a folder with that name.
    const own = page !== undefined && /^(?:index|[a-z\d[\]./_-]+)$/u.test(page) ? page : undefined;
    const path = app ?? own?.replace(/(?:^|\/)index$/u, '');
    if (path === undefined) return undefined;
    const parts = path.split('/').filter((part) => part !== '' && !/^\(.*\)$|^@/u.test(part));
    return '/' + parts.map((part) => segmentOf(part)).join('/');
}
/** Layouts around a page, innermost first. */
function layoutsOf(name: string): readonly string[] {
    const app = /(?:^|\/)app\//u.exec(name);
    if (!app) return [];
    const root = name.slice(0, app.index + app[0].length - 1);
    const found: string[] = [];
    let folder = name.replace(/\/[^/]*$/u, '');
    while (folder.startsWith(root)) {
        found.push(folder + '/layout.tsx', folder + '/layout.jsx');
        folder = folder.includes('/') ? folder.replace(/\/[^/]*$/u, '') : '';
    }
    return found;
}
