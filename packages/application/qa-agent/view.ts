import type {
    AgentCoverage,
    AgentManifest,
    CheckCard,
    Registration,
    Spec,
    TestCase,
} from '@ade/contracts';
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
        return ProjectView.fromState(await project.load(root), sources, root, cards);
    }
    static async fromState(
        state: QaProjectState,
        sources: AgentDependencies['sources'],
        root: string,
        cards: readonly CheckCard[]
    ): Promise<ProjectView> {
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
        manifest: Pick<AgentManifest, 'excluded'>,
        e2e = false
    ): AgentCoverage {
        return coverageOf(this.state, cards, manifest, e2e);
    }
    changes(registration: Registration | undefined, e2e = false): AgentChanges {
        const checks = registration?.checks ?? [];
        const kinds = checks.map((check) => ({
            id: check.card.id,
            kind: freshnessOf(check, this.specs, this.files),
        }));
        const of = (wanted: Freshness) =>
            kinds.filter(({ kind }) => kind === wanted).map(({ id }) => id);
        const cards = checks.map(({ card }) => card);
        const { uncovered, deferred } = this.coverage(
            cards,
            registration?.manifest ?? { excluded: [] },
            e2e
        );
        return {
            reprove: of('reprove'),
            rewrite: of('rewrite'),
            remove: of('remove'),
            uncovered,
            ...(deferred ? { deferred } : {}),
        };
    }
}
export function cardsOf(registration: Registration | undefined): readonly CheckCard[] {
    return registration?.checks.map(({ card }) => card) ?? [];
}

/** A registration is evidence that a test exists, not that the latest run passed. */
export async function projectTests(
    root: string,
    state: QaProjectState,
    registration: Registration,
    sources: AgentDependencies['sources']
): Promise<readonly TestCase[]> {
    if (
        state.problems.length > 0 ||
        !state.specs.some((s) => s.status === 'ready' && s.route !== null)
    )
        return [];
    const view = await ProjectView.fromState(state, sources, root, cardsOf(registration));
    return registration.checks
        .filter((check) => freshnessOf(check, state.specs, view.files) === 'fresh')
        .map(({ card }) => ({
            file: `.ade/qa/checks/${card.id}.mjs`,
            line: 1,
            level: 'e2e',
            active: true,
            title: card.title,
            ids: [
                ...new Set([
                    ...card.covers,
                    ...(card.title.match(/(?<![\w-])BUG-[\dA-F]{8}(?![\w-])/gu) ?? []),
                ]),
            ],
        }));
}
