import type { AgentCoverage, AgentManifest, CheckCard, Registration, Spec } from '@ade/contracts';
import type { AgentChanges, QaProjectState } from '@ade/ports';
import { coverageOf, freshnessOf, pathsOf, type AgentFiles, type Freshness } from '@ade/quality';
import type { AgentDependencies } from './dependencies.js';

/** What the documents and the files of a project say at one moment. */
export class ProjectView {
    private constructor(
        readonly state: QaProjectState,
        readonly files: AgentFiles
    ) {}
    static async load(
        { project, sources }: Pick<AgentDependencies, 'project' | 'sources'>,
        root: string,
        cards: readonly CheckCard[]
    ): Promise<ProjectView> {
        const state = await project.load(root);
        // A document that cannot be read could hide the very criterion that has changed.
        if (state.problems.length > 0) throw new Error('QA documents have problems');
        if (!state.specs.some(({ status, route }) => status === 'ready' && route !== null))
            throw new Error('No screens to check');
        const paths = [...new Set(cards.flatMap((card) => pathsOf(card)))];
        const found = paths.length === 0 ? [] : await sources.read(root, paths);
        return new ProjectView(state, new Map(found.map(({ file, ...rest }) => [file, rest])));
    }
    get specs(): readonly Spec[] {
        return this.state.specs;
    }
    coverage(
        cards: readonly CheckCard[],
        manifest: Pick<AgentManifest, 'excluded'>
    ): AgentCoverage {
        return coverageOf(this.state, cards, manifest);
    }
    changes(registration: Registration | undefined): AgentChanges {
        const checks = registration?.checks ?? [];
        const kinds = checks.map((check) => ({
            id: check.card.id,
            kind: freshnessOf(check, this.specs, this.files),
        }));
        const of = (wanted: Freshness) =>
            kinds.filter(({ kind }) => kind === wanted).map(({ id }) => id);
        const cards = checks.map(({ card }) => card);
        const { uncovered } = this.coverage(cards, registration?.manifest ?? { excluded: [] });
        return {
            reprove: of('reprove'),
            rewrite: of('rewrite'),
            remove: of('remove'),
            uncovered,
        };
    }
}
export function cardsOf(registration: Registration | undefined): readonly CheckCard[] {
    return registration?.checks.map(({ card }) => card) ?? [];
}
