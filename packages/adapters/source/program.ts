import path from 'node:path';
import ts from 'typescript';
import type { SourceText } from './project.js';

// The files are only known by these names. The compiler never sees the real file system.
const ROOT = '/project';
const base: ts.CompilerOptions = {
    allowJs: true,
    allowImportingTsExtensions: true,
    jsx: ts.JsxEmit.Preserve,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    resolveJsonModule: true,
    noLib: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.Latest,
    types: [],
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Only the names under which a project imports its own files matter. */
function aliasesOf(configs: ReadonlyMap<string, string>): Pick<ts.CompilerOptions, 'paths'> {
    const paths: Record<string, string[]> = {};
    for (const [file, text] of configs) {
        const parsed: unknown = ts.parseConfigFileTextToJson(file, text).config;
        const options = isRecord(parsed) ? parsed['compilerOptions'] : undefined;
        if (!isRecord(options) || !isRecord(options['paths'])) continue;
        const from = typeof options['baseUrl'] === 'string' ? options['baseUrl'] : '.';
        const folder = path.posix.join(ROOT, path.posix.dirname(file), from);
        for (const [name, targets] of Object.entries(options['paths']))
            if (Array.isArray(targets) && paths[name] === undefined)
                paths[name] = targets
                    .filter((target) => typeof target === 'string')
                    .map((target) => path.posix.join(folder, target));
    }
    return Object.keys(paths).length > 0 ? { paths } : {};
}

/** Knows nothing but the given files. */
function hostOf(texts: ReadonlyMap<string, string>): ts.CompilerHost {
    const folders = new Set([...texts.keys()].flatMap((file) => parents(file)));
    return {
        fileExists: (file) => texts.has(file),
        readFile: (file) => texts.get(file),
        directoryExists: (folder) => folders.has(folder),
        getSourceFile: (file, language) => {
            const text = texts.get(file);
            return text === undefined ? undefined : ts.createSourceFile(file, text, language, true);
        },
        getCanonicalFileName: (file) => file,
        getCurrentDirectory: () => ROOT,
        getDefaultLibFileName: () => 'lib.d.ts',
        getNewLine: () => '\n',
        useCaseSensitiveFileNames: () => true,
        writeFile: () => {
            throw new Error('Analysis does not write');
        },
    };
}

/** The code of a project, parsed and joined by its imports. It is never run. */
export class Code {
    readonly checker: ts.TypeChecker;
    readonly files: readonly ts.SourceFile[];
    readonly tests: readonly ts.SourceFile[];
    constructor(sources: readonly SourceText[], configs: ReadonlyMap<string, string>) {
        const code = sources.filter(({ language }) => language === 'code');
        const known = sources.filter(({ language }) => ['code', 'json'].includes(language));
        const texts = new Map(known.map(({ file, text }) => [path.posix.join(ROOT, file), text]));
        const options = { ...base, ...aliasesOf(configs) };
        const program = ts.createProgram({
            rootNames: code.map(({ file }) => path.posix.join(ROOT, file)),
            options,
            host: hostOf(texts),
        });
        this.checker = program.getTypeChecker();
        const parsed = program
            .getSourceFiles()
            .filter(({ fileName }) => texts.has(fileName) && !fileName.endsWith('.json'));
        const tests = new Set(code.filter(({ test }) => test).map(({ file }) => file));
        this.files = parsed.filter((file) => !tests.has(this.nameOf(file)));
        this.tests = parsed.filter((file) => tests.has(this.nameOf(file)));
    }
    nameOf({ fileName }: ts.SourceFile): string {
        return path.posix.relative(ROOT, fileName);
    }
    lineOf(node: ts.Node): number {
        const file = node.getSourceFile();
        return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    }
    /** What a name stands for, across files. */
    symbolOf(name: ts.Node): ts.Symbol | undefined {
        const { parent } = name;
        const found =
            ts.isShorthandPropertyAssignment(parent) && parent.name === name
                ? this.checker.getShorthandAssignmentValueSymbol(parent)
                : this.checker.getSymbolAtLocation(name);
        if (!found || (found.flags & ts.SymbolFlags.Alias) === 0) return found;
        const target = this.checker.getAliasedSymbol(found);
        // An installed package is not part of the project, so its names lead nowhere.
        return target.declarations === undefined ? found : target;
    }
    all<T extends ts.Node>(
        files: readonly ts.SourceFile[],
        test: (node: ts.Node) => node is T
    ): readonly T[] {
        return files.flatMap((file) => descendants(file, test));
    }
}
function parents(file: string): readonly string[] {
    const folder = path.posix.dirname(file);
    return folder === file ? [folder] : [folder, ...parents(folder)];
}
export function descendants<T extends ts.Node>(
    root: ts.Node,
    test: (node: ts.Node) => node is T
): readonly T[] {
    const found: T[] = [];
    const visit = (node: ts.Node): void => {
        if (test(node)) found.push(node);
        ts.forEachChild(node, visit);
    };
    visit(root);
    return found;
}
