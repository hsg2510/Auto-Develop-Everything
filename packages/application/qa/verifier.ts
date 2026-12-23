import type { Charter, QaConclusion, QaOutcome, Spec } from '@ade/contracts';
import type { QaAdvisorPort } from '@ade/ports';
import { signalFindings, type Finding } from '@ade/quality';
import { AdvisorUnavailable } from './advisor.js';
import type { Desk } from './desk.js';
import { outlineOf, type Investigated } from './investigator.js';
import type { Replay, Replayer } from './replay.js';
import { reasonOf } from './wording.js';

type Reproduced = Extract<Replay, { status: 'reproduced' }>;
/** Either a stored bug, or the reason why the failure is no more than a suspicion. */
type Confirmation = { readonly bugId: string } | { readonly doubt: string };

function claimed(
    { charter, steps, judgement }: Investigated,
    conclusion: QaConclusion
): Finding | undefined {
    // An error that the browser noticed is reported as such, whoever pointed at it.
    if (judgement.kind !== 'failed' || judgement.check.kind === 'clean') return undefined;
    const { title, expected, actual, severity, testLevel, testReason } = conclusion;
    return {
        charter,
        steps,
        oracle: 'spec',
        check: judgement.check,
        title: title.trim() === '' ? charter.title : title,
        expected,
        actual,
        severity,
        testLevel,
        testReason,
    };
}

/** Turns what one visit saw into an outcome. Only a repeated failure becomes a bug. */
export class Verifier {
    constructor(
        private readonly replayer: Replayer,
        private readonly advisor: QaAdvisorPort,
        private readonly desk: Desk
    ) {}
    /** Whether the result rests on a failure that has been seen only once. */
    doubtful({ judgement, signals }: Investigated): boolean {
        return judgement.kind === 'failed' || signals.some((s) => s.kind !== 'write-blocked');
    }
    async outcome(found: Investigated): Promise<QaOutcome> {
        const { judgement } = found;
        const reason = 'reason' in judgement ? judgement.reason : null;
        const result = judgement.kind === 'failed' ? 'suspected' : judgement.kind;
        return this.#outcome(found, { result, reason, bugIds: [] });
    }
    unconfirmed(found: Investigated): Promise<QaOutcome> {
        const reason = '실패를 한 번 봤지만 실행이 멈춰 다시 확인하지 못했습니다.';
        return this.#outcome(found, { result: 'suspected', reason, bugIds: [] });
    }
    skipped({ id, kind, title }: Charter, reason: string): QaOutcome {
        const nothing = { steps: [], checks: [], bugIds: [], capture: null };
        return { id, kind, title, result: 'skipped', reason, ...nothing };
    }
    async verify(found: Investigated, spec: Spec, signal: AbortSignal): Promise<QaOutcome> {
        const { charter, conclusion, steps, signals, judgement } = found;
        const main = conclusion && claimed(found, conclusion);
        const findings = [...(main ? [main] : []), ...signalFindings(charter, steps, signals)];
        const bugIds = new Set<string>();
        const doubts = 'reason' in judgement ? [judgement.reason] : [];
        for (const finding of findings) {
            signal.throwIfAborted();
            const confirmed = await this.#confirm(finding, spec, signal);
            if ('bugId' in confirmed) bugIds.add(confirmed.bugId);
            else doubts.push(confirmed.doubt);
        }
        const reason = doubts.length === 0 ? null : doubts.join(' ');
        const result = bugIds.size > 0 ? 'bug' : 'suspected';
        return this.#outcome(found, { result, reason, bugIds: [...bugIds] });
    }

    async #confirm(finding: Finding, spec: Spec, signal: AbortSignal): Promise<Confirmation> {
        const { charter, steps, check, actual } = finding;
        const { start, role } = charter;
        const replay = await this.replayer.replay({ start, role, steps, check });
        if (replay.status === 'held')
            return { doubt: `다시 해 보니 나타나지 않았습니다: ${actual}` };
        if (replay.status === 'broken')
            return { doubt: `같은 절차를 다시 할 수 없었습니다. ${reasonOf(replay.reason)}` };
        const objection = await this.#objection(finding, spec, { replay, signal });
        if (objection !== undefined) return { doubt: objection };
        const bug = await this.desk.report(finding, replay.capture);
        return { bugId: bug.id };
    }
    /** An error of the service needs no document to be wrong. */
    async #objection(
        finding: Finding,
        spec: Spec,
        { replay, signal }: { replay: Reproduced; signal: AbortSignal }
    ): Promise<string | undefined> {
        if (finding.oracle !== 'spec') return undefined;
        const { charter, steps, check, expected, actual } = finding;
        const claim = { charter, steps, check, expected, actual, page: replay.page };
        try {
            const review = await this.advisor.review({ ...claim, spec: outlineOf(spec) }, signal);
            return review.supported
                ? undefined
                : `명세만으로는 버그라고 볼 수 없습니다: ${review.reason}`;
        } catch (error) {
            if (!(error instanceof AdvisorUnavailable)) throw error;
            return '재현했지만 AI가 답하지 않아 명세와 대조하지 못했습니다.';
        }
    }
    async #outcome(
        { charter, steps, checks, capture }: Investigated,
        ending: Pick<QaOutcome, 'result' | 'reason' | 'bugIds'>
    ): Promise<QaOutcome> {
        const { id, kind, title } = charter;
        const name = await this.desk.keep(id, capture);
        return { id, kind, title, steps, checks, capture: name, ...ending };
    }
}
