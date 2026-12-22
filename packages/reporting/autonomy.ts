import type {
    AutonomyView,
    Condition,
    InterventionRecord,
    RequirementRecord,
    ResourceRecord,
    SessionRecord,
} from '@ade/contracts';
import type { ReportExecution } from './execution.js';
import type { ReportUi } from './ui.js';

interface SectionText {
    readonly key: string;
    readonly title: string;
    readonly about: string;
    // Shown when the run recorded the subject and found nothing.
    readonly empty: string;
}
export interface AutonomySection extends SectionText {
    readonly note: string;
    readonly urgent: boolean;
    readonly intro: readonly HTMLElement[];
    readonly items: readonly HTMLElement[];
}
interface Outline extends SectionText {
    readonly items: (view: AutonomyView) => HTMLElement[];
    readonly intro?: (view: AutonomyView) => HTMLElement[];
    // Records that still need a person, with the words that say so.
    readonly open?: (view: AutonomyView) => readonly [count: number, label: string];
}

/** Sections of the autonomous execution tab, including those about people and data. */
export class ReportAutonomy {
    readonly #outline: readonly Outline[] = [
        {
            key: 'access',
            title: '인증 상태와 계정 역할',
            about: '화면에서 확인한 로그인 상태입니다. 쿠키와 토큰은 보고서에 저장하지 않습니다.',
            empty: '확인된 로그인 세션이 없습니다.',
            intro: (view) => [this.login(view)],
            items: (view) => view.sessions.map((s) => this.session(s)),
        },
        {
            key: 'interventions',
            title: '사용자 개입 요청',
            about: '완료 신고만으로는 해결로 바뀌지 않습니다. Agent가 재개 조건을 화면에서 다시 확인합니다.',
            empty: '사용자에게 요청한 항목이 없습니다.',
            open: (view) => [
                view.interventions.filter((r) => this.ui.waiting(r)).length,
                '처리 필요',
            ],
            items: (view) =>
                view.interventions
                    .toSorted((a, b) => Number(this.ui.waiting(b)) - Number(this.ui.waiting(a)))
                    .map((r) => this.intervention(r)),
        },
        {
            key: 'resources',
            title: '테스트 데이터',
            about: 'Agent가 직접 만들었고 고유 표식으로 확인할 수 있는 데이터입니다.',
            empty: 'Agent가 만든 테스트 데이터가 없습니다.',
            intro: (view) => [this.cleanup(view)],
            open: (view) => [view.resources.filter((r) => this.remains(r)).length, '정리 미완료'],
            items: (view) => view.resources.map((r) => this.resource(r, view)),
        },
        {
            key: 'requirements',
            title: '데이터 요구사항',
            about: '화면의 기능을 사용하기 전에 있어야 하는 데이터입니다.',
            empty: '발견한 데이터 요구사항이 없습니다.',
            items: (view) => view.requirements.map((r) => this.requirement(r, view)),
        },
        {
            key: 'writes',
            title: '확인되지 않은 쓰기',
            about: '서비스에 반영됐는지 확인하지 못한 변경입니다. 완료한 것으로 보지 않습니다.',
            empty: '결과가 불확실한 쓰기가 없습니다.',
            open: (view) => [view.unresolvedWrites.length, '확인 필요'],
            items: (view) => this.execution.writes(view),
        },
        {
            key: 'recoveries',
            title: '복구 이력',
            about: '멈춘 실행을 다시 시작할 때 사용한 기록과 시도별 대조 결과입니다.',
            empty: '중단 뒤 다시 시작한 기록이 없습니다.',
            items: (view) => this.execution.recoveries(view),
        },
        {
            key: 'workers',
            title: '병렬 Worker',
            about: '거절한 결과는 작업 임대가 끝난 뒤 도착해 반영하지 않은 결과입니다.',
            empty: 'Worker 기록이 없습니다.',
            items: (view) => this.execution.workers(view),
        },
        {
            key: 'plans',
            title: '시나리오 계획',
            about: '여러 화면을 순서대로 거치는 목표와 진행 위치입니다.',
            empty: '세운 시나리오 계획이 없습니다.',
            items: (view) => this.execution.plans(view),
        },
        {
            key: 'experiments',
            title: '입력 경계 실험',
            about: '화면에 표시된 입력 제약과 실제 반응을 비교했습니다.',
            empty: '실행한 입력 실험이 없습니다.',
            items: (view) => this.execution.experiments(view),
        },
        {
            key: 'hypotheses',
            title: '도메인 가설',
            about: '화면에서 추정한 데이터와 규칙입니다. 검증된 명세가 아닙니다.',
            empty: '세운 도메인 가설이 없습니다.',
            items: (view) => this.execution.hypotheses(view),
        },
        {
            key: 'amendments',
            title: '권한 변경',
            about: '실행을 시작한 뒤 사용자가 바꾼 허용 범위입니다.',
            empty: '실행 중 바꾼 권한이 없습니다.',
            items: (view) => this.execution.amendments(view),
        },
    ];
    #sections: readonly AutonomySection[] | undefined;
    constructor(
        private readonly ui: ReportUi,
        private readonly execution: ReportExecution
    ) {}
    get collected(): boolean {
        return this.ui.data.autonomy !== undefined;
    }
    /** Built once, so opened histories stay open while the reader searches. */
    sections(): readonly AutonomySection[] {
        this.#sections ??= this.#outline.map((outline) => this.section(outline));
        return this.#sections;
    }
    private section(outline: Outline): AutonomySection {
        const { key, title, about, empty } = outline;
        const text = { key, title, about, empty };
        const view = this.ui.data.autonomy;
        if (!view) return { ...text, note: '미수집', urgent: false, intro: [], items: [] };
        const items = outline.items(view);
        const [open, label] = outline.open?.(view) ?? [0, ''];
        const note = open > 0 ? label + ' ' + String(open) : String(items.length) + '건';
        return { ...text, note, urgent: open > 0, intro: outline.intro?.(view) ?? [], items };
    }
    private remains(r: ResourceRecord): boolean {
        return r.cleanup.status !== 'Cleaned';
    }
    private login(view: AutonomyView): HTMLElement {
        const u = this.ui;
        const box = u.element('div', '', 'facts');
        const { login, mode, sessions } = view;
        const roles = new Set([u.data.scope.role, ...sessions.map((s) => s.role)]);
        const seen = [...roles].map((role) => {
            const features = u.data.features.filter((f) => f.roles?.includes(role) === true);
            return role + ' · ' + String(features.length) + '개';
        });
        u.field(box, '시작 역할', [u.data.scope.role]);
        u.field(box, '실행 방식', [u.words.modes[mode]]);
        u.field(box, '역할별 기능', seen);
        if (login === null) {
            u.field(box, '로그인 설정', ['없음 · 로그인 없이 접근한 화면만 탐색']);
            return box;
        }
        u.field(box, '로그인 역할', [login.role]);
        u.field(box, '계정 별칭', [login.account]);
        const policy =
            login.policy === 'auto'
                ? '저장된 세션과 허용된 방법을 먼저 시도'
                : '시도하지 않고 로그인이 필요한 경로를 보류';
        u.field(box, '자동 로그인', [policy]);
        return box;
    }
    private cleanup(view: AutonomyView): HTMLElement {
        const box = this.ui.element('div', '', 'facts');
        const plan =
            view.cleanup === false
                ? '정리하지 않도록 설정한 실행'
                : '삭제가 허용된 데이터만 끝나기 전에 삭제';
        this.ui.field(box, '정리 방식', [plan]);
        return box;
    }
    private session(s: SessionRecord): HTMLElement {
        const u = this.ui;
        const { sessions, methods } = u.words;
        const valid = s.status === 'Valid';
        const box = u.record(s.id, s.role + ' 역할 · 계정 ' + s.account, [
            [sessions[s.status], valid ? 'good' : 'wait'],
            [methods[s.method], ''],
        ]);
        const signals = s.signals.map((name) => u.words.signal(name));
        u.field(box, '확인한 신호', signals.length > 0 ? signals : ['기록 없음']);
        u.field(box, '확인 시각', [u.words.time(s.verifiedAt)]);
        const expiry = s.expiresAt === null ? '알 수 없음' : u.words.time(s.expiresAt);
        u.field(box, '만료 시각', [expiry]);
        return box;
    }
    private condition(c: Condition): (string | Node)[] {
        const u = this.ui;
        switch (c.type) {
            case 'session': {
                const account = c.role + ' 역할(계정 ' + c.account + ')의 세션이 확인됨';
                return [account, '로그인 주소 ' + c.loginUrl];
            }
            case 'access': {
                return ['로그인이나 권한 안내 없이 화면이 열림', ...this.place(c.location.stateId)];
            }
            case 'control': {
                const control = '‘' + u.action(c.actionId) + '’ 컨트롤을 사용할 수 있음';
                return [control, ...this.place(c.location.stateId)];
            }
            case 'marker': {
                const places = c.locations.flatMap((location) => this.place(location.stateId));
                const once =
                    c.marker === null
                        ? '표식이 없어 화면만으로 확인할 수 없음 · 직접 확인 필요'
                        : '표식 ' + c.marker + ' 항목이 정확히 1건 보임';
                return [once, u.link('actions', c.attemptId), ...places];
            }
            case 'permission': {
                const effect = u.words.effects[c.effect];
                return ['‘' + effect + '’ 행동을 허용 · 격리된 테스트 환경에서만 가능'];
            }
        }
    }
    private place(stateId: string | null): Node[] {
        return stateId === null ? [] : [this.ui.link('states', stateId)];
    }
    private intervention(r: InterventionRecord): HTMLElement {
        const u = this.ui;
        const tone = this.ui.waiting(r) ? 'wait' : r.status === 'Resolved' ? 'good' : '';
        const box = u.record(r.id, u.words.kinds[r.kind], [[u.words.requests[r.status], tone]]);
        u.field(box, '이유', [u.words.reason(r.reason)]);
        const guide = u.element('p', r.guide, 'guide');
        if (this.ui.waiting(r)) box.append(guide);
        else u.field(box, '안내한 내용', [guide]);
        u.field(box, '재개 조건', this.condition(r.condition));
        u.field(box, '재확인 방법', [r.recheck]);
        this.affected(box, r);
        u.field(box, '요청 번호', [u.element('code', r.id)]);
        this.history(box, r);
        return box;
    }
    private affected(box: HTMLElement, r: InterventionRecord): void {
        const u = this.ui;
        const rows = r.affected.map(({ stateId, actionId }) => {
            const row = u.element('div');
            const feature = u.data.features.find((f) => f.actionIds.includes(actionId));
            row.append(u.link('states', stateId));
            row.append(feature ? u.link('tree', feature.id) : u.action(actionId));
            return row;
        });
        const list = u.element('div');
        u.folded(list, rows, 4, '곳');
        u.field(box, '막힌 경로', rows.length > 0 ? [list] : ['기록 없음']);
    }
    private history(box: HTMLElement, r: InterventionRecord): void {
        const u = this.ui;
        const more = u.element('details');
        more.append(u.element('summary', '처리 이력 ' + String(r.history.length) + '건'));
        const list = u.element('ol', '', 'history');
        const { requests, actors } = u.words;
        for (const { at, from, to, actor, note } of r.history) {
            const line = u.element('li');
            const change = (from === null ? '요청' : requests[from]) + ' → ' + requests[to];
            line.append(
                u.element('strong', change),
                u.element('small', u.words.time(at) + ' · ' + actors[actor]),
                u.element('p', u.words.reason(note))
            );
            list.append(line);
        }
        more.append(list);
        box.append(more);
    }
    private resource(r: ResourceRecord, view: AutonomyView): HTMLElement {
        const u = this.ui;
        const { status, reason, attemptIds, updatedAt } = r.cleanup;
        const box = u.record(r.id, r.kind, [
            [u.words.cleanup[status], this.remains(r) ? 'wait' : 'good'],
        ]);
        u.field(box, '표식', [u.element('code', r.marker)]);
        u.field(box, '만든 시도', [u.link('actions', r.attemptId), u.words.time(r.createdAt)]);
        const proofs = r.evidenceIds.map((id) => u.proof(id, false));
        u.field(box, '소유권 근거', [r.basis, ...proofs]);
        u.field(box, '있는 화면', this.place(r.location.stateId));
        u.field(box, '마지막 표시', r.appearance === '' ? [] : [r.appearance]);
        const parents = view.resources.filter((item) => r.dependsOn.includes(item.id));
        const parentLinks = parents.map((item) => u.resource(item));
        u.field(box, '필요한 데이터', parentLinks.length > 0 ? parentLinks : ['없음']);
        const attempts = attemptIds.map((id) => u.link('actions', id));
        const why = reason === null ? [] : [u.words.reason(reason)];
        u.field(box, '정리 기록', [...why, ...attempts, u.words.time(updatedAt)]);
        return box;
    }
    private requirement(r: RequirementRecord, view: AutonomyView): HTMLElement {
        const u = this.ui;
        const box = u.record(r.id, r.subject, [
            [u.words.needs[r.status], r.status === 'Satisfied' ? 'good' : 'wait'],
        ]);
        const proofs = r.evidenceIds.map((id) => u.proof(id, false));
        u.field(box, '판단 근거', [r.basis, ...proofs]);
        u.field(box, '필요한 곳', [
            u.link('states', r.stateId),
            r.actionId === null ? '화면 전체' : u.action(r.actionId),
        ]);
        u.field(box, '역할', [r.role]);
        u.field(box, '준비 방법', [r.source === null ? '정하지 않음' : u.words.sources[r.source]]);
        const data = view.resources.filter((item) => item.id === r.resourceId);
        const links = data.map((item) => u.resource(item));
        u.field(box, '준비한 데이터', links);
        const requests = view.interventions.filter((item) => item.id === r.requestId);
        const requestLinks = requests.map((item) => u.request(item));
        u.field(box, '연결된 요청', requestLinks);
        return box;
    }
}
