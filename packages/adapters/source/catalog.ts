import {
    catalogSchema,
    type FactOf,
    type FileChange,
    type SourceCatalog,
    type SourceFact,
    type SourceRequest,
} from '@ade/contracts';
import type { SourceAnalyzer } from '@ade/ports';
import ts from 'typescript';
import { Conditions } from './conditions.js';
import { entityFacts, isSql, modelsOf, tablesOf } from './entities.js';
import { InterfaceReader } from './interface.js';
import { Code } from './program.js';
import { readProject, type ProjectFiles, type SourceText } from './project.js';
import { Resolver } from './resolver.js';
import { safeText } from './secrets.js';
import { ServerReader } from './servers.js';
import { TestReader } from './specs.js';

const ANALYZER = 'typescript-v1';
const MAX_FACTS = 20_000;

/** Tables that the project describes, in files of their own or inside of the code. */
function entitiesOf(sources: readonly SourceText[], code: Code): readonly FactOf<'entity'>[] {
    const written = sources.flatMap(({ file, text, language, test }) => {
        if (test) return [];
        if (language === 'sql') return entityFacts(tablesOf(text), file, text);
        return language === 'prisma' ? entityFacts(modelsOf(text), file, text) : [];
    });
    const texts = code.all(
        code.files,
        (node) => ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)
    );
    const inside = texts.flatMap((node) => {
        const sql = node.getText();
        if (!/\bcreate\s+table\b/iu.test(sql) || isSql(sql)) return [];
        const file = node.getSourceFile();
        return entityFacts(tablesOf(sql), code.nameOf(file), file.text, node.getStart());
    });
    // The first description of a table counts. Later ones are usually older versions.
    const known = new Map<string, FactOf<'entity'>>();
    for (const fact of [...written, ...inside])
        if (!known.has(fact.name)) known.set(fact.name, fact);
    return [...known.values()];
}
function changesOf(project: ProjectFiles, facts: readonly SourceFact[]): readonly FileChange[] {
    const used = new Set(facts.map(({ place }) => place.file));
    return project.sources.flatMap(({ file }): FileChange[] => {
        const sinceBuild = project.sinceBuild(file);
        if (!used.has(file) && sinceBuild !== true) return [];
        const change = project.changeOf(file);
        return [{ file, commit: change?.commit ?? null, at: change?.at ?? null, sinceBuild }];
    });
}
function nameOf(sources: readonly SourceText[]): string | null {
    const text = sources.find(({ file }) => file === 'package.json')?.text;
    const name = text === undefined ? undefined : /"name"\s*:\s*"([^"]+)"/u.exec(text)?.[1];
    return name === undefined ? null : safeText(name, 100);
}

/** Reads an approved project. It never runs, builds or changes anything there. */
export class TypeScriptAnalyzer implements SourceAnalyzer {
    constructor(private readonly now: () => number) {}
    async analyze({ path, build }: SourceRequest): Promise<SourceCatalog> {
        const project = await readProject(path, build);
        const facts = this.#facts(project);
        const kept = facts.slice(0, MAX_FACTS);
        const warnings = [...project.warnings];
        if (kept.length < facts.length) warnings.push('source-facts-limited');
        return catalogSchema.parse({
            version: 1,
            analyzer: ANALYZER,
            project: nameOf(project.sources),
            revision: project.revision,
            dirty: project.dirty,
            build: project.build,
            analyzedAt: this.now(),
            files: project.counts,
            warnings,
            facts: kept,
            changes: changesOf(project, kept),
        });
    }
    #facts({ sources }: ProjectFiles): readonly SourceFact[] {
        const configs = sources.filter(({ file }) =>
            /(?:^|\/)[jt]sconfig[\w.]*\.json$/u.test(file)
        );
        const code = new Code(sources, new Map(configs.map(({ file, text }) => [file, text])));
        const resolver = new Resolver(code);
        const conditions = new Conditions(resolver);
        const entities = entitiesOf(sources, code);
        const names = entities.map(({ name }) => name);
        const facts = [
            ...new InterfaceReader(code).read(),
            ...new ServerReader(code, conditions, resolver).read(names),
            ...entities,
            ...new TestReader(code, resolver, conditions).read(),
        ];
        return [...new Map(facts.map((fact) => [fact.id, fact])).values()];
    }
}
