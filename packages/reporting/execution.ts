import type {
    Attempt,
    AutonomyView,
    HypothesisRecord,
    InterventionRecord,
    PlanRecord,
    RecoveryRecord,
    WorkerRecord,
} from '@ade/contracts';
import type { ReportDetails } from './details.js';
import type { Tone, ReportUi } from './ui.js';

/** How the run spent its work: uncertain writes, restarts, workers, plans and experiments. */
export class ReportExecution {
    constructor(
        private readonly ui: ReportUi,
        private readonly detail: ReportDetails
    ) {}
    writes(view: AutonomyView): HTMLElement[] {
        return view.unresolvedWrites
            .map((id) => this.ui.attempts.get(id))
            .filter((a) => a !== undefined)
            .map((a) => this.write(a, view));
    }
    private write(a: Attempt, view: AutonomyView): HTMLElement {
        const u = this.ui;
        const { attempts, effects } = u.words;
        const box = u.record(a.id, u.action(a.actionId), [
            // The page changed, but the record that proves the creation was never found.
            [a.status === 'Observed' ? '만든 데이터를 확인하지 못함' : attempts[a.status], 'wait'],
            ['예상 영향 ' + effects[a.effect], ''],
        ]);
        const request = view.interventions.find(
            ({ condition }) => condition.type === 'marker' && condition.attemptId === a.id
        );
        box.append(u.element('p', this.advice(a, request), 'guide'));
        u.field(box, '시도', [u.link('actions', a.id), u.words.time(a.startedAt)]);
        u.field(box, '표식', a.marker === undefined ? [] : [u.element('code', a.marker)]);
        u.field(box, '직전 화면', a.from === null ? [] : [u.link('states', a.from)]);
        u.field(box, '사유', a.reason === null ? [] : [u.words.reason(a.reason)]);
        u.field(box, '연결된 요청', request ? [u.request(request)] : []);
        return box;
    }
    private advice(a: Attempt, request: InterventionRecord | undefined): string {
        const caution = '확인하기 전에 같은 변경을 다시 실행하면 중복될 수 있습니다.';
        if (request && this.ui.waiting(request))
            return '연결된 요청의 안내에 따라 서비스 화면에서 반영 여부를 확인하세요. ' + caution;
        const subject =
            a.marker === undefined ? '이 변경이 반영됐는지' : '표식 ' + a.marker + '이 있는지';
        return '서비스 화면에서 ' + subject + ' 직접 확인하세요. ' + caution;
    }
    recoveries(view: AutonomyView): HTMLElement[] {
        return view.recoveries.map((r) => this.recovery(r));
    }
    private recovery(r: RecoveryRecord): HTMLElement {
        const u = this.ui;
        const { causes } = u.words;
        const unresolved = r.reconciled.filter((entry) => entry.outcome === 'unresolved').length;
        const checked = r.reconciled.length;
        const box = u.record(r.id, causes[r.cause] + ' 뒤 다시 시작', [
            ...(checked > 0 ? ([['시도 ' + String(checked) + '건 대조', '']] as const) : []),
            ...(unresolved > 0
                ? ([['확인하지 못한 시도 ' + String(unresolved) + '건', 'wait']] as const)
                : []),
        ]);
        u.field(box, '시각', [u.words.time(r.at)]);
        const start =
            r.checkpointSeq === null
                ? '사용할 수 있는 체크포인트가 없어 원장 처음부터 다시 적용'
                : '체크포인트 #' + String(r.checkpointSeq);
        u.field(box, '시작 지점', [start]);
        u.field(box, '다시 적용', ['원장 기록 ' + String(r.replayed) + '건']);
        u.field(box, '제외한 체크포인트', r.discarded.length > 0 ? r.discarded : ['없음']);
        this.reconciled(box, r);
        return box;
    }
    private reconciled(box: HTMLElement, r: RecoveryRecord): void {
        const u = this.ui;
        const rows = r.reconciled.map(({ attemptId, outcome, marker, reason }) => {
            const row = u.element('div', '', 'row');
            row.append(
                u.link('actions', attemptId),
                u.element('strong', u.words.reconciliations[outcome])
            );
            if (marker !== null) row.append(' ', u.element('code', marker));
            const why = u.words.reason(reason);
            if (why !== u.words.reconciliations[outcome]) row.append(u.element('p', why));
            return row;
        });
        const list = u.element('div');
        u.folded(list, rows, 5, '건');
        u.field(box, '시도 대조', rows.length > 0 ? [list] : ['대조할 시도 없음']);
    }
    workers(view: AutonomyView): HTMLElement[] {
        return view.workers.map((worker) => this.worker(worker));
    }
    private worker(w: WorkerRecord): HTMLElement {
        const u = this.ui;
        const box = u.record(w.id, w.id, []);
        const stats = u.element('div', '', 'stats');
        const amounts = [
            ['작업', w.tasks],
            ['시도', w.attempts],
            ['발견', w.discoveries],
            ['거절한 결과', w.stale],
        ] as const;
        for (const [label, amount] of amounts) {
            const cell = u.element('div', String(amount));
            cell.prepend(u.element('small', label));
            stats.append(cell);
        }
        box.append(stats);
        u.field(box, '역할', [w.roles.length > 0 ? w.roles.join(' · ') : '기록 없음']);
        const end = w.stoppedAt === null ? '종료 기록 없음' : u.words.time(w.stoppedAt);
        u.field(box, '활동 시간', [u.words.time(w.startedAt) + ' → ' + end]);
        return box;
    }
    plans(view: AutonomyView): HTMLElement[] {
        return view.plans.map((plan) => this.plan(plan, view));
    }
    private plan(plan: PlanRecord, view: AutonomyView): HTMLElement {
        const u = this.ui;
        const tones: Record<PlanRecord['status'], Tone> = {
            Planned: '',
            Running: '',
            Completed: 'good',
            Blocked: 'wait',
            Abandoned: 'wait',
        };
        const box = u.record(plan.id, plan.goal, [
            [u.words.plans[plan.status], tones[plan.status]],
            [u.words.origins[plan.origin], ''],
        ]);
        u.field(box, '사유', plan.reason === null ? [] : [u.words.reason(plan.reason)]);
        u.field(box, '역할', [plan.role]);
        const needs = view.requirements.filter((r) => plan.requires.includes(r.id));
        const links = needs.map((r) => u.requirement(r));
        u.field(box, '선행 데이터', links);
        this.steps(box, plan);
        return box;
    }
    private steps(box: HTMLElement, plan: PlanRecord): void {
        const u = this.ui;
        const list = u.element('ol', '', 'steps');
        for (const [index, step] of plan.steps.entries()) {
            const line = u.element('li');
            const effect = u.words.effects[step.effect];
            line.append(
                u.element('strong', step.name),
                u.element('small', this.progress(plan, index) + ' · ' + effect),
                u.element('p', '예상 결과 · ' + step.expect)
            );
            if (step.stateId !== null) line.append(u.link('states', step.stateId));
            list.append(line);
        }
        box.append(list);
    }
    private progress(plan: PlanRecord, index: number): string {
        if (plan.status === 'Completed' || index < plan.cursor) return '완료';
        if (index > plan.cursor) return '아직 실행 안 함';
        const current: Record<Exclude<PlanRecord['status'], 'Completed'>, string> = {
            Planned: '다음 단계',
            Running: '진행 중',
            Blocked: '여기서 막힘',
            Abandoned: '여기서 중단',
        };
        return current[plan.status];
    }
    experiments(view: AutonomyView): HTMLElement[] {
        return view.experiments.map((e) => this.detail.experiment(e));
    }
    hypotheses(view: AutonomyView): HTMLElement[] {
        return view.hypotheses.map((h) => this.hypothesis(h));
    }
    private hypothesis(h: HypothesisRecord): HTMLElement {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        const tones: Record<HypothesisRecord['status'], Tone> = {
            Proposed: '',
            Supported: 'good',
            Refuted: 'wait',
        };
        row.append(u.element('strong', h.entity), u.element('p', h.rule));
        u.badges(row, [
            [u.words.hypotheses[h.status], tones[h.status]],
            [u.words.origins[h.origin], ''],
        ]);
        row.append(u.link('states', h.stateId), u.element('span', u.action(h.actionId)), ' ');
        u.folded(
            row,
            h.evidenceIds.map((id) => u.proof(id, false)),
            3,
            '개 근거'
        );
        return row;
    }
    amendments(view: AutonomyView): HTMLElement[] {
        const u = this.ui;
        return view.amendments.map(({ at, effect, change }) => {
            const row = u.element('div', '', 'row');
            const verb = change === 'grant' ? ' 행동 허용' : ' 행동 허용 취소';
            row.append(
                u.element('strong', '‘' + u.words.effects[effect] + '’' + verb),
                u.element('small', u.words.time(at))
            );
            return row;
        });
    }
}
