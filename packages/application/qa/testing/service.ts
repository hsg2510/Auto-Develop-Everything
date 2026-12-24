import type {
    Bug,
    QaCheck,
    QaConclusion,
    QaLedger,
    QaMove,
    QaPage,
    QaReport,
    QaReview,
    QaSignal,
    QaStep,
    Spec,
    TestCase,
} from '@ade/contracts';
import type {
    QaAdvisorPort,
    QaArchivePort,
    QaBrowserPort,
    QaClaim,
    QaProjectPort,
    QaProjectState,
    QaStepResult,
    QaTurn,
    QaVisit,
} from '@ade/ports';

export const title = { role: 'textbox', name: '제목' } as const;
export const add = { role: 'button', name: '추가' } as const;
export const adding: readonly QaStep[] = [
    { kind: 'fill', target: title, value: '우유 {{unique}}' },
    { kind: 'click', target: add },
];
export const list = { role: 'list', name: '할 일 목록' } as const;
export const reloading: readonly QaStep[] = [
    { kind: 'remember', target: list },
    { kind: 'reload' },
];
export const listed: QaCheck = { kind: 'text', text: '우유 {{unique}}', present: true };

/** A to-do list in memory. Its entries outlive every browser, like those of a real service. */
export class FakeService {
    readonly entries: string[] = [];
    readonly visits: QaVisit[] = [];
    /** How many visits were open when each one began, itself included. */
    readonly company: number[] = [];
    /** Entries that the service silently loses. */
    loses: (visit: number) => boolean = () => false;
    /** What the browser notices when an entry is added. */
    signal: ((visit: number) => QaSignal | undefined) | undefined;
    /** Another entry appears whenever the page is loaded again. */
    grows: (visit: number) => boolean = () => false;
    /** Adding an entry makes the page answer no more. */
    freezes: (visit: number) => boolean = () => false;
    /** The button has another name in a later version. */
    renamed = false;
    active = 0;
    browser(): QaBrowserPort {
        return new FakeBrowser(this);
    }
}
class FakeBrowser implements QaBrowserPort {
    #visit: QaVisit | undefined;
    #number = 0;
    #field = '';
    #frozen = false;
    #memory: string | undefined;
    readonly #signals: QaSignal[] = [];
    constructor(private readonly service: FakeService) {}
    open(visit: QaVisit): Promise<QaStepResult> {
        this.#visit = visit;
        this.#number = this.service.visits.push(visit);
        this.service.active++;
        this.service.company.push(this.service.active);
        return Promise.resolve({ status: 'done' });
    }
    act(step: QaStep): Promise<QaStepResult> {
        if (step.kind === 'remember') {
            this.#memory = this.service.entries.join('\n');
            return Promise.resolve({ status: 'done', content: this.#memory });
        }
        if (step.kind === 'reload' && this.service.grows(this.#number))
            this.service.entries.push('빵');
        if (step.kind === 'fill') this.#field = this.#value(step.value);
        if (step.kind === 'click') {
            if (this.service.renamed)
                return Promise.resolve({ status: 'failed', reason: 'target-missing' });
            if (!this.service.loses(this.#number)) this.service.entries.push(this.#field);
            const signal = this.service.signal?.(this.#number);
            if (signal) this.#signals.push(signal);
            this.#frozen = this.service.freezes(this.#number);
        }
        return Promise.resolve({ status: 'done' });
    }
    read(): Promise<QaPage> {
        if (this.#frozen) return Promise.reject(new Error('page-unavailable'));
        const outline = this.service.entries.map((entry) => `- listitem: ${entry}`).join('\n');
        const signals = [...this.#signals];
        return Promise.resolve({ path: '/todos', title: '할 일', outline, whole: true, signals });
    }
    holds(check: QaCheck): Promise<boolean> {
        if (this.#frozen) return Promise.reject(new Error('page-unavailable'));
        if (check.kind === 'clean')
            return Promise.resolve(!this.#signals.some(({ kind }) => kind === check.signal));
        if (check.kind === 'same')
            return Promise.resolve(this.service.entries.join('\n') === this.#memory);
        if (check.kind !== 'text') throw new Error('Not part of this service');
        const present = this.service.entries.includes(this.#value(check.text));
        return Promise.resolve(present === check.present);
    }
    capture(): Promise<Uint8Array> {
        return Promise.resolve(new Uint8Array([1]));
    }
    close(): Promise<void> {
        if (this.#visit) this.service.active--;
        this.#visit = undefined;
        return Promise.resolve();
    }
    #value(text: string): string {
        return text.replaceAll('{{unique}}', this.#visit?.unique ?? '');
    }
}

export const conclusion: QaConclusion = {
    kind: 'conclude',
    verdict: 'passed',
    checks: [listed],
    title: '추가한 할 일이 사라진다',
    expected: '목록에 보인다',
    actual: '목록에 없다',
    severity: 'major',
    testLevel: 'e2e',
    testReason: '화면과 저장이 함께 움직인다',
};
/** Does the steps and then claims what the test wants it to claim. */
export function does(
    steps: readonly QaStep[],
    claim: Partial<QaConclusion> = {}
): (turn: QaTurn) => QaMove {
    return ({ history }) =>
        history.length === 0
            ? { kind: 'act', steps: [...steps] }
            : { ...conclusion, ...claim, kind: 'conclude' };
}
/** Adds an entry first. */
export function adds(claim: Partial<QaConclusion> = {}): (turn: QaTurn) => QaMove {
    return does(adding, claim);
}
/** Loads the page again and claims a failure only after a claimed success was refused. */
export function reloads(turn: QaTurn): QaMove {
    const verdict = turn.objection === undefined ? 'passed' : 'failed';
    return does(reloading, { verdict, checks: [{ kind: 'same', target: list }] })(turn);
}
export class ScriptedAdvisor implements QaAdvisorPort {
    readonly turns: QaTurn[] = [];
    readonly claims: QaClaim[] = [];
    readonly moves = new Map<string, (turn: QaTurn) => QaMove>();
    opinion: QaReview = { supported: true, reason: '명세가 요구한다' };
    next(turn: QaTurn): Promise<QaMove> {
        this.turns.push(turn);
        const move = this.moves.get(turn.charter.id);
        return move ? Promise.resolve(move(turn)) : Promise.reject(new Error('No answer'));
    }
    review(claim: QaClaim): Promise<QaReview> {
        this.claims.push(claim);
        return Promise.resolve(this.opinion);
    }
}

export function specOf(count = 1, change: Partial<Spec> = {}): Spec {
    const criteria = Array.from({ length: count }, (_, index) => ({
        id: `TODO-ADD-0${String(index + 1)}`,
        title: '추가하면 목록에 보인다',
        given: [],
        when: ['제목을 넣고 추가한다'],
        expected: ['목록에 보인다'],
        check: 'qa' as const,
        risk: 'normal' as const,
        byCase: false,
        line: 20 + index,
    }));
    return {
        id: 'TODO-ADD',
        title: '할 일 추가',
        status: 'ready',
        file: 'docs/specs/todo-add.md',
        route: '/todos',
        roles: ['guest'],
        code: ['src/todos.ts'],
        codeDigest: 'a'.repeat(24),
        purpose: '할 일을 적어 둔다',
        exclusions: [],
        preconditions: [],
        fields: [],
        probes: [],
        unknowns: [],
        ...change,
        criteria: change.criteria ?? criteria,
    };
}
/** Keeps what a run writes, so that the next run starts from it. */
export class FakeProject implements QaProjectPort, QaArchivePort {
    specs: readonly Spec[] = [specOf()];
    problems: QaProjectState['problems'] = [];
    tests: readonly TestCase[] = [];
    ledger: QaLedger = { version: 1, entries: [] };
    readonly bugs = new Map<string, Bug>();
    readonly captures: string[] = [];
    readonly shown: string[] = [];
    readonly reports: QaReport[] = [];
    load(): Promise<QaProjectState> {
        const { specs, problems, tests, ledger } = this;
        const bugs = [...this.bugs.values()];
        return Promise.resolve({ specs, problems, warnings: [], tests, ledger, bugs });
    }
    saveBug(_project: string, bug: Bug, capture?: string): Promise<string> {
        this.bugs.set(bug.id, bug);
        if (capture !== undefined) this.shown.push(capture);
        return Promise.resolve(`docs/qa/bugs/${bug.id}.md`);
    }
    saveLedger(_project: string, ledger: QaLedger): Promise<void> {
        this.ledger = ledger;
        return Promise.resolve();
    }
    capture(_runId: string, name: string): Promise<string> {
        this.captures.push(name);
        return Promise.resolve(name + '.png');
    }
    publish(report: QaReport): Promise<readonly string[]> {
        this.reports.push(report);
        return Promise.resolve(['/data/report.json']);
    }
    /** A test that names the ID, as a developer would add it after a report. */
    testFor(id: string): void {
        const test = { file: 'a.test.ts', line: 1, title: id, level: 'e2e', active: true } as const;
        this.tests = [...this.tests, { ...test, ids: [id] }];
    }
}
