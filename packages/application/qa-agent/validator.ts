import {
    AGENT_CONTRACT,
    type AgentPlace,
    type CheckCard,
    type CheckProblem,
    type RegisteredCheck,
    type Registration,
} from '@ade/contracts';
import type { SealedAgent, ValidationReceipt } from '@ade/ports';
import { inParallel } from '@ade/qa';
import { basisOf, cardProblems, freshnessOf, lostCoverage, manifestProblems } from '@ade/quality';
import type { AgentDependencies } from './dependencies.js';
import { sampleProblems, type Proof, type Prover } from './prover.js';
import { ProjectView } from './view.js';

/** Gives a prover for the files of one version. */
export type Proving = (folder: string) => Prover;
export interface Candidate {
    readonly sealed: SealedAgent;
    readonly cards: readonly CheckCard[];
    readonly view: ProjectView;
    readonly current: Registration | undefined;
    readonly problems: readonly CheckProblem[];
}
interface Proved {
    readonly check: RegisteredCheck | undefined;
    readonly problems: readonly CheckProblem[];
}

/** Decides whether a draft may replace the version in use. */
export class Validator {
    // A module that has been proven stays so while one command is running.
    readonly #proofs = new Map<string, Proof>();
    /** Without `files` the draft is the candidate. */
    constructor(
        private readonly deps: AgentDependencies,
        private readonly files?: ReadonlyMap<string, string>
    ) {}

    /** Everything that can be told without the service. */
    async examine(
        place: AgentPlace,
        only?: (card: CheckCard, sealed: SealedAgent) => boolean
    ): Promise<Candidate> {
        const { store, host } = this.deps;
        await host.ready();
        const sealed = await store.seal(place, this.files);
        const { cards, problems } = await host.describe(sealed.folder);
        const view = await ProjectView.load(this.deps, place.project, cards);
        const current = await store.current(place);
        const found = [...problems];
        if (cards.length + problems.length === 0)
            found.push({ check: 'agent.json', message: 'checks 폴더에 검사가 없습니다.' });
        const candidate = { sealed, cards, view, current, problems: found };
        for (const card of cards.filter((item) => only?.(item, sealed) ?? true)) {
            const own = [
                ...cardProblems(card, view.specs, view.files),
                ...this.#unread(candidate, card),
            ];
            // Without evidence it does not matter what the functions say.
            found.push(...own, ...(own.length > 0 ? [] : await this.#samples(sealed, card)));
        }
        return candidate;
    }
    /** What concerns the version as a whole. */
    completeness(candidate: Candidate): readonly CheckProblem[] {
        const { sealed, cards, view } = candidate;
        return [
            ...manifestProblems(sealed.manifest, cards, view.specs),
            ...this.lost(candidate).map((id) => ({
                check: 'agent.json',
                message: `쓰던 검사가 지키던 조건이 빠집니다: ${id}. 검사를 되살리거나 excluded에 이유를 적으세요.`,
            })),
        ];
    }
    /** Criteria that valid checks watch now and this version would not. */
    lost({ sealed, cards, view, current }: Candidate): readonly string[] {
        const { specs, files } = view;
        const valid = current && {
            ...current,
            checks: current.checks.filter((check) =>
                ['fresh', 'reprove'].includes(freshnessOf(check, specs, files))
            ),
        };
        return lostCoverage(valid, cards, sealed.manifest, specs);
    }
    async prove(candidate: Candidate, card: CheckCard, prover: Prover): Promise<Proved> {
        const kept = this.#kept(candidate, card);
        if (kept) return { check: kept, problems: [] };
        const module = candidate.sealed.modules.get(card.id) ?? '';
        const proof = this.#proofs.get(module) ?? (await prover.prove(card));
        this.#proofs.set(module, proof);
        const say = (message: string): Proved => ({
            check: undefined,
            problems: [{ check: card.id, message }],
        });
        if (proof.status === 'refused')
            return {
                check: undefined,
                problems: proof.reasons.map((message) => ({ check: card.id, message })),
            };
        const { defects } = candidate.sealed.manifest;
        if (proof.status === 'disputed' && !defects.some(({ check }) => check === card.id))
            return say(disputeOf(proof));
        return {
            problems: [],
            check: {
                card,
                module,
                basis: basisOf(card, candidate.view.specs, candidate.view.files),
                proof: proof.status,
                provenAt: this.deps.clock.now(),
            },
        };
    }
    async validate(place: AgentPlace, proving: Proving, workers = 1): Promise<ValidationReceipt> {
        const candidate = await this.examine(place);
        const { sealed, cards } = candidate;
        const problems = [...candidate.problems, ...this.completeness(candidate)];
        if (problems.length > 0) return this.receipt(candidate, [], problems);
        const prover = proving(sealed.folder);
        const found = new Map<string, RegisteredCheck>();
        await inParallel(cards, workers, async (card) => {
            const proved = await this.prove(candidate, card, prover);
            if (proved.check) found.set(card.id, proved.check);
            problems.push(...proved.problems);
        });
        const checks = cards.flatMap(({ id }) => found.get(id) ?? []);
        if (problems.length > 0) return this.receipt(candidate, checks, problems);
        await this.deps.store.register(place, {
            version: AGENT_CONTRACT,
            id: sealed.id,
            registeredAt: this.deps.clock.now(),
            manifest: sealed.manifest,
            checks,
        });
        return this.receipt(candidate, checks, [], sealed.id);
    }
    receipt(
        { view, cards, sealed }: Candidate,
        checks: readonly RegisteredCheck[],
        problems: readonly CheckProblem[],
        registered: string | null = null
    ): ValidationReceipt {
        const of = (wanted: RegisteredCheck['proof']) =>
            checks.filter(({ proof }) => proof === wanted).map(({ card }) => card.id);
        return {
            registered,
            problems,
            proven: of('proven'),
            disputed: of('disputed'),
            coverage: view.coverage(cards, sealed.manifest),
        };
    }

    /** The same module on the same code needs no second proof. */
    #kept(candidate: Candidate, card: CheckCard): RegisteredCheck | undefined {
        const known = unchanged(candidate, card);
        const { specs, files } = candidate.view;
        return known && freshnessOf(known, specs, files) === 'fresh' ? known : undefined;
    }
    /** An author who has not touched the check cannot have read the new words of the document. */
    #unread(candidate: Candidate, card: CheckCard): readonly CheckProblem[] {
        const known = unchanged(candidate, card);
        const { specs, files } = candidate.view;
        if (!known || freshnessOf(known, specs, files) !== 'rewrite') return [];
        const message = `명세가 바뀌었는데 검사가 그대로입니다: ${card.covers.join(', ')}. 바뀐 문장을 읽고 근거와 판정을 고치세요.`;
        return [{ check: card.id, message }];
    }
    async #samples(sealed: SealedAgent, card: CheckCard): Promise<readonly CheckProblem[]> {
        const judge = (seen: Parameters<AgentDependencies['host']['judge']>[2]) =>
            this.deps.host.judge(sealed.folder, card.id, seen);
        const messages = await sampleProblems(card, judge);
        return messages.map((message) => ({ check: card.id, message }));
    }
}
/** The registered check, if the module has stayed the same. */
function unchanged({ sealed, current }: Candidate, card: CheckCard): RegisteredCheck | undefined {
    const known = current?.checks.find((check) => check.card.id === card.id);
    return known?.module === sealed.modules.get(card.id) ? known : undefined;
}
function disputeOf({ violations }: Extract<Proof, { status: 'disputed' }>): string {
    const [first] = violations;
    const what = first ? `${first.criterion} 기대 ${first.expected} / 실제 ${first.actual}. ` : '';
    return `지금 앱에서 위반을 보고합니다. ${what}검사와 앱 중 무엇이 틀렸는지 명세로 확인하세요. 앱의 결함이면 agent.json의 defects에 이유를 적으세요.`;
}
