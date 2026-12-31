import type { AgentEvent, CheckHostPort } from '@ade/ports';
import type { CheckCard, CheckFault, Json, Violation } from '@ade/contracts';
import { emptied, notices, strayViolation } from '@ade/quality';
import type { Judged, Visitor } from './visitor.js';

export type Settled =
    | { readonly status: 'passed'; readonly visit: Judged }
    | { readonly status: 'failed'; readonly visit: Judged }
    | { readonly status: 'unstable'; readonly visit: Judged }
    | { readonly status: 'blocked'; readonly reason: string };
export type Proof =
    | { readonly status: 'proven' }
    | { readonly status: 'disputed'; readonly violations: readonly Violation[] }
    | { readonly status: 'refused'; readonly reasons: readonly string[] };

type Judge = (seen: Json) => ReturnType<CheckHostPort['judge']>;
/** Null stands for a judgement that did not come about. */
async function violationsOf(judge: Judge, seen: Json): Promise<readonly Violation[] | null> {
    const answer = await judge(seen);
    return answer.status === 'done' ? answer.value : null;
}
/** Whether the judge tells right from wrong by itself, without any service. */
export async function sampleProblems(card: CheckCard, judge: Judge): Promise<readonly string[]> {
    const problems: string[] = [];
    for (const { name, seen } of card.accepts) {
        const first = await violationsOf(judge, seen);
        const second = await violationsOf(judge, seen);
        if (first === null) problems.push(`정상 예시를 판정하지 못했습니다: ${name}`);
        else if (first.length > 0) problems.push(`정상 예시를 거부했습니다: ${name}`);
        if (JSON.stringify(first) !== JSON.stringify(second))
            problems.push(`같은 관찰에 대한 판정이 일정하지 않습니다: ${name}`);
        problems.push(...(await emptyProblems(judge, seen)));
    }
    for (const { name, seen, breaks } of card.rejects) {
        const found = await violationsOf(judge, seen);
        const stray = strayViolation(card, found ?? []);
        if (stray !== undefined) problems.push(`covers에 없는 조건을 판정했습니다: ${stray}`);
        if (found === null || !notices(found, breaks))
            problems.push(`틀린 예시에서 ${breaks} 위반을 찾지 못했습니다: ${name}`);
    }
    return [...new Set(problems)];
}
async function emptyProblems(judge: Judge, seen: Json): Promise<readonly string[]> {
    const found = await violationsOf(judge, emptied(seen));
    return found?.length === 0
        ? ['아무것도 보지 않아도 통과합니다. 화면이 그려졌다는 근거도 함께 관찰하고 판정하세요.']
        : [];
}

/** Finds out in the running service whether a check may be trusted. */
export class Prover {
    constructor(
        private readonly visitor: Visitor,
        private readonly observe: (event: AgentEvent) => void
    ) {}
    /** A violation counts only if a fresh visit shows it again. */
    async settle(card: CheckCard): Promise<Settled> {
        this.observe({ kind: 'checking', check: card.id });
        const first = await this.visitor.visit(card);
        if (first.status === 'blocked') return first;
        if (first.violations.length === 0) return { status: 'passed', visit: first };
        const second = await this.visitor.visit(card);
        if (second.status === 'blocked') return second;
        const status = second.violations.length === 0 ? 'unstable' : 'failed';
        return { status, visit: status === 'failed' ? second : first };
    }
    /** Reasons why the check would miss a defect. */
    async blindSpots(card: CheckCard): Promise<readonly string[]> {
        const reasons: string[] = [];
        for (const fault of card.faults) {
            if (this.visitor.cancelled) return ['중단되어 결함 검출을 끝까지 확인하지 못했습니다.'];
            this.observe({ kind: 'checking', check: card.id, fault: fault.name });
            const reason = await this.#missed(card, fault);
            if (reason !== undefined) reasons.push(reason);
        }
        return reasons;
    }
    async prove(card: CheckCard): Promise<Proof> {
        const settled = await this.settle(card);
        if (settled.status === 'blocked')
            return refused(`끝까지 실행하지 못했습니다: ${settled.reason}`);
        if (settled.status === 'unstable') return refused('같은 앱에서 결과가 일정하지 않습니다.');
        if (settled.status === 'failed')
            return { status: 'disputed', violations: settled.visit.violations };
        const reasons = [
            ...(await emptyProblems((seen) => this.visitor.judge(card, seen), settled.visit.seen)),
            ...(await this.blindSpots(card)),
        ];
        if (reasons.length > 0) return { status: 'refused', reasons };
        // The visits before may have left data behind that the check cannot stand.
        const again = await this.settle(card);
        return again.status === 'passed'
            ? { status: 'proven' }
            : refused('결함을 확인한 뒤 다시 실행하면 통과하지 못합니다.');
    }

    async #missed(card: CheckCard, fault: CheckFault): Promise<string | undefined> {
        const { name, breaks } = fault;
        const result = await this.visitor.visit(card, fault);
        if (result.status === 'blocked')
            return `결함 ‘${name}’에서 실행이 멈췄습니다. 검출로 세지 않습니다: ${result.reason}`;
        if (result.disturbed === 0)
            return `결함 ‘${name}’이 화면이나 응답을 바꾸지 못했습니다. 위치를 확인하세요.`;
        return notices(result.violations, breaks)
            ? undefined
            : `결함 ‘${name}’을 놓쳤습니다. ${breaks} 위반을 보고해야 합니다.`;
    }
}
function refused(reason: string): Proof {
    return { status: 'refused', reasons: [reason] };
}
