import type {
    AgentDraft,
    AgentManifest,
    AgentPlace,
    CheckCard,
    CheckProblem,
    SourceFact,
    Spec,
} from '@ade/contracts';
import type { AuthorTask, SealedAgent, SourceExcerpt } from '@ade/ports';
import { findSubject } from '@ade/quality';
import type { AgentDependencies } from './dependencies.js';
import type { Candidate, Proving, Validator } from './validator.js';
import { cardsOf, ProjectView } from './view.js';

const ROUNDS = 3;
const unreadable: readonly CheckProblem[] = [
    {
        check: 'agent.json',
        message:
            '답의 형식이 맞지 않습니다. 파일 이름은 checks/나 lib/ 아래의 소문자 이름.mjs로, 이유는 다섯 글자 이상으로 적으세요.',
    },
];
interface Material {
    readonly facts: readonly SourceFact[];
    readonly tests: readonly SourceExcerpt[];
}
interface Assignment {
    readonly place: AgentPlace;
    readonly spec: Spec;
    /** Criteria that need a check of this version, unless the author gives a reason against it. */
    readonly wanted: readonly string[];
    readonly proving: Proving;
}
/** The draft before a feature was written. It comes back when the author gives up. */
interface Before {
    readonly sealed: SealedAgent;
    readonly files: ReadonlyMap<string, string>;
}
function idsOf({ criteria, probes }: Spec): readonly string[] {
    return [...criteria, ...probes].map(({ id }) => id);
}
function belongs(card: CheckCard, spec: Spec): boolean {
    return idsOf(spec).some((id) => card.covers.includes(id));
}
function manifestOf(
    { excluded, defects, version }: AgentManifest,
    draft: AgentDraft,
    { spec, wanted }: Assignment
): AgentManifest {
    const own = idsOf(spec);
    const answered = new Set([...wanted, ...draft.excluded.map(({ id }) => id)]);
    const named = new Set(draft.defects.map(({ check }) => check));
    return {
        version,
        // An author may only speak of the feature that it was asked about.
        excluded: [
            ...excluded.filter(({ id }) => !answered.has(id)),
            ...draft.excluded.filter(({ id }) => own.includes(id)),
        ],
        defects: [...defects.filter(({ check }) => !named.has(check)), ...draft.defects],
    };
}

/** Lets a provider write the checks of one feature after the other, with the reasons of a refusal. */
export class Writer {
    constructor(
        private readonly deps: AgentDependencies,
        private readonly validator: Validator,
        private readonly signal: AbortSignal
    ) {}
    /** Returns why some features were given up. Their part of the draft is as it was before. */
    async write(place: AgentPlace, proving: Proving): Promise<readonly CheckProblem[]> {
        const { store, sources, author } = this.deps;
        const work = await this.#work(place, proving);
        if (work.length === 0) return [];
        await author.ready?.();
        const { project } = place;
        const material = {
            facts: await sources.facts(project),
            tests: await sources.tests(project),
        };
        const given: CheckProblem[] = [];
        for (const assignment of work) {
            const before = { sealed: await store.seal(place), files: await store.read(place) };
            const problems = await this.#feature(assignment, before, material);
            if (problems.length > 0) await this.#restore(place, before);
            given.push(...problems);
        }
        return given;
    }

    /** Takes away what the documents no longer ask for, and finds out what they ask for now. */
    async #work(place: AgentPlace, proving: Proving): Promise<readonly Assignment[]> {
        const { store } = this.deps;
        const current = await store.current(place);
        const view = await ProjectView.load(this.deps, place.project, cardsOf(current));
        const { rewrite, remove, uncovered } = view.changes(current);
        await store.reject(
            place,
            remove.map((id) => `checks/${id}.mjs`)
        );
        const { specs } = view;
        const { manifest, modules } = await store.seal(place);
        await store.write(place, new Map(), {
            ...manifest,
            excluded: manifest.excluded.filter(({ id }) => findSubject(specs, id) !== undefined),
            defects: manifest.defects.filter(({ check }) => modules.has(check)),
        });
        const lost = this.validator.lost(await this.validator.examine(place, () => false));
        const stale = cardsOf(current).filter(({ id }) => rewrite.includes(id));
        const wanted = new Set([...uncovered, ...lost, ...stale.flatMap(({ covers }) => covers)]);
        return specs
            .filter(({ status }) => status === 'ready')
            .map((spec) => ({
                place,
                spec,
                proving,
                wanted: idsOf(spec).filter((id) => wanted.has(id)),
            }))
            .filter((assignment) => assignment.wanted.length > 0);
    }
    async #feature(
        assignment: Assignment,
        before: Before,
        { facts, tests }: Material
    ): Promise<readonly CheckProblem[]> {
        const { store, host, sources, observe } = this.deps;
        const { place, spec, wanted } = assignment;
        const { cards } = await host.describe(before.sealed.folder);
        const mine = cards.filter((card) => belongs(card, spec));
        const own = new Set(mine.map(({ id }) => `checks/${id}.mjs`));
        // An earlier attempt may have finished this feature before it stopped at another one.
        let objections = own.size === 0 ? [] : await this.#objections(assignment, before);
        if (own.size > 0 && objections.length === 0) return [];
        const code = await sources.read(place.project, spec.code);
        const material = { spec, wanted, facts, sources: [...code, ...tests] };
        for (let round = 1; round <= ROUNDS; round++) {
            this.#proceed();
            observe?.({ kind: 'writing', spec: spec.id, round });
            const files = await this.#shown(place, own);
            const draft = await this.#ask({ ...material, files, objections });
            objections = unreadable;
            if (!draft) continue;
            for (const { path } of draft.files) own.add(path);
            const written = new Map(draft.files.map(({ path, content }) => [path, content]));
            const manifest = manifestOf(before.sealed.manifest, draft, assignment);
            await store.write(place, written, manifest);
            objections = await this.#objections(assignment, before);
            if (objections.length === 0) return [];
        }
        return objections;
    }
    /** Null for an answer that nobody can read. Asking again may help, unlike with other failures. */
    async #ask(task: AuthorTask): Promise<AgentDraft | null> {
        try {
            return await this.deps.author.write(task, this.signal);
        } catch (error) {
            if (error instanceof Error && error.message.endsWith('_MALFORMED_RESPONSE'))
                return null;
            throw error;
        }
    }
    /** Modules of the feature, and those that every check may import. */
    async #shown(
        place: AgentPlace,
        own: ReadonlySet<string>
    ): Promise<ReadonlyMap<string, string>> {
        const files = await this.deps.store.read(place);
        return new Map([...files].filter(([name]) => name.startsWith('lib/') || own.has(name)));
    }
    /** Everything that speaks against the draft, as far as this feature or its author can matter. */
    async #objections(assignment: Assignment, before: Before): Promise<readonly CheckProblem[]> {
        const { place, spec, proving } = assignment;
        // A shared module may change checks of other features as well.
        const touched = (id: string, { modules }: SealedAgent) =>
            modules.get(id) !== before.sealed.modules.get(id);
        const concerns = (card: CheckCard, sealed: SealedAgent) =>
            belongs(card, spec) || touched(card.id, sealed);
        const candidate = await this.validator.examine(place, concerns);
        const { sealed, cards } = candidate;
        const mine = cards.filter((card) => concerns(card, sealed));
        const problems = [
            ...candidate.problems.filter(
                ({ check }) => check === 'agent.json' || touched(check, sealed) || has(mine, check)
            ),
            ...this.validator.completeness(candidate),
            ...unanswered(assignment, candidate),
        ];
        if (problems.length > 0) return problems;
        const prover = proving(sealed.folder);
        const found: CheckProblem[] = [];
        for (const card of mine) {
            this.#proceed();
            const proved = await this.validator.prove(candidate, card, prover);
            found.push(...proved.problems);
        }
        return found;
    }
    #proceed(): void {
        if (this.signal.aborted) throw new Error('Agent writing stopped');
    }
    async #restore(place: AgentPlace, { sealed, files }: Before): Promise<void> {
        const { store } = this.deps;
        const now = await store.read(place);
        const changed = [...now].filter(([name, text]) => files.get(name) !== text);
        await store.reject(
            place,
            changed.map(([name]) => name)
        );
        await store.write(place, files, sealed.manifest);
    }
}
function has(cards: readonly CheckCard[], id: string): boolean {
    return cards.some((card) => card.id === id);
}
/** Silence is no answer: a criterion gets a check, or a reason why it cannot have one. */
function unanswered({ wanted }: Assignment, { cards, sealed }: Candidate): readonly CheckProblem[] {
    const answered = new Set([
        ...cards.flatMap(({ covers }) => covers),
        ...sealed.manifest.excluded.map(({ id }) => id),
    ]);
    return wanted
        .filter((id) => !answered.has(id))
        .map((id) => ({
            check: 'agent.json',
            message: `${id}: 검사가 없습니다. 검사를 작성하거나, 브라우저로 확인할 수 없으면 excluded에 이유를 적으세요.`,
        }));
}
