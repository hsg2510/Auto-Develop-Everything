import type { ReportUi } from './ui.js';
import type { FeatureRecord, UIState, Transition, Attempt } from '@ade/contracts';

type Edge = Readonly<{ from: string; to: string; caption: string }>;

export class ReportDetails {
    constructor(private readonly ui: ReportUi) {}
    feature(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        target.append(
            u.element('div', u.mark(f.id) + '   /   ' + f.category, 'kicker'),
            u.element('h2', f.name),
            u.element('p', f.description)
        );
        const badges = u.element('div', '', 'badges');
        for (const level of f.levels) badges.append(u.element('span', u.levels[level], level));
        target.append(badges);
        this.fields(target, f);
        target.append(
            u.button(
                '기능 관계 보기 →',
                () => {
                    u.navigate('graph', f.id);
                },
                'link'
            )
        );
        this.paths(target, f);
        this.activity(target, f);
        this.claims(target, f);
        u.heading(target, '화면과 근거');
        u.proofs(target, f.evidenceIds);
    }
    private fields(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        u.field(target, '검증 결과', [f.verdict === 'UNCHECKED' ? '기준 미적용' : f.verdict]);
        u.field(target, '선행 조건', f.preconditions);
        u.field(target, '입력', f.inputs);
        u.field(target, '제약', f.constraints);
        u.field(target, '예상 효과', f.expectedEffects);
        u.field(target, '관찰 결과', f.observedEffects);
        u.field(target, '부수 효과', f.sideEffects);
        u.field(target, '다른 이름', f.aliases);
    }
    private paths(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        u.heading(target, '탐색 경로');
        const reaches = (path: readonly string[]) => f.actionIds.includes(path.at(-1) ?? '');
        const [first, ...other] = f.paths.toSorted(
            (a, b) => Number(reaches(b)) - Number(reaches(a)) || a.length - b.length
        );
        if (first) u.path(target, first);
        if (other.length > 0) {
            const more = u.element('details');
            more.append(u.element('summary', '다른 경로 ' + String(other.length) + '개'));
            for (const path of other) u.path(more, path);
            target.append(more);
        }
        for (const id of f.stateIds) target.append(u.link('states', id));
    }
    private activity(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        const held = u.data.pending.filter(
            (item) => f.actionIds.includes(item.actionId) && f.stateIds.includes(item.stateId)
        );
        if (held.length > 0) {
            u.heading(target, '미실행 사유');
            for (const item of held) {
                const row = u.element('div', '', 'row');
                row.append(
                    u.link('states', item.stateId),
                    u.element(
                        'p',
                        u.action(item.actionId) + ' · ' + u.reason(item.reason),
                        'warning'
                    )
                );
                target.append(row);
            }
        }
        const attempts = u.data.attempts.filter((a) => a.featureId === f.id);
        if (attempts.length === 0) return;
        u.heading(target, '행동별 변화');
        for (const attempt of attempts) this.attempt(target, attempt);
    }
    private claims(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        const more = u.element('details');
        more.append(u.element('summary', '주장과 근거 ' + String(f.claims.length) + '건'));
        for (const item of f.claims) {
            const row = u.element('div', '', 'row');
            row.append(
                u.element('strong', item.origin + ' · ' + u.levels[item.level]),
                u.element('p', item.statement)
            );
            if (item.retracted !== undefined)
                row.append(u.element('p', '철회 · ' + item.retracted, 'warning'));
            for (const id of item.evidenceIds) row.append(u.proof(id, false));
            more.append(row);
        }
        target.append(more);
    }
    attempt(target: HTMLElement, a: Attempt): void {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        const transition = u.data.transitions.find((t) => t.attemptId === a.id);
        row.append(
            u.element('strong', u.action(a.actionId)),
            u.element('small', a.kind + ' · ' + a.status)
        );
        if (a.from !== null) row.append(u.link('states', a.from));
        if (transition)
            row.append(
                ' → ',
                u.link('states', transition.to),
                u.element('p', transition.effect || '변화 미감지')
            );
        if (a.reason !== null) row.append(u.element('p', u.reason(a.reason), 'warning'));
        if (a.featureId !== null) row.append(u.link('tree', a.featureId));
        for (const id of a.evidenceIds) row.append(u.proof(id, false));
        target.append(row);
    }
    private transitionText(t: Transition): string {
        return this.ui.action(t.actionId) + (t.effect ? '' : ' · 변화 미감지');
    }
    state(target: HTMLElement, s: UIState): void {
        const u = this.ui;
        this.graph(
            target,
            'states',
            s.id,
            u.data.transitions.map((t) => ({ ...t, caption: this.transitionText(t) }))
        );
        u.heading(target, '화면 정보');
        u.field(target, '주소', s.instances);
        u.field(target, '템플릿', [s.template]);
        u.field(target, '안정화', [s.observation.stable ? '확인' : '시간 초과']);
        u.field(target, '화면 문구', [s.observation.summary]);
        u.field(target, '대화상자', s.observation.dialogs);
        u.path(target, s.path);
        this.scenarios(target, s);
        u.heading(target, '이 화면의 기능');
        for (const feature of u.data.features)
            if (feature.stateIds.includes(s.id)) target.append(u.link('tree', feature.id));
        u.heading(target, '화면과 근거');
        u.proofs(target, s.evidenceIds);
    }
    private scenarios(target: HTMLElement, s: UIState): void {
        const u = this.ui;
        const paths = u.data.scenarios.filter((scenario) => scenario.stateId === s.id);
        if (paths.length === 0) return;
        const details = u.element('details');
        details.append(
            u.element('summary', '이 화면에 도착한 경로 ' + String(paths.length) + '개')
        );
        for (const path of paths) {
            u.path(details, path.actionIds);
            details.append(u.element('p', path.effect));
        }
        target.append(details);
    }
    private relationText(kind: string, basis: string): string {
        const names = new Map([
            ['LEADS_TO', '후속 기능'],
            ['CONTAINS', '하위 기능'],
            ['ENABLES', '활성화'],
            ['REQUIRES', '필수 조건'],
        ]);
        const path = basis.split(' → ').map((id) => {
            if (this.ui.states.has(id)) return this.ui.mark(id);
            return this.ui.actions.get(id)?.name ?? id;
        });
        return (names.get(kind) ?? kind) + ' · ' + path.join(' → ');
    }
    relationships(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        const edges = u.data.relations.map((r) => ({
            ...r,
            caption: this.relationText(r.kind, r.basis),
        }));
        this.graph(target, 'graph', f.id, edges);
        target.append(
            u.button(
                '기능 상세 보기 →',
                () => {
                    u.navigate('tree', f.id);
                },
                'link'
            )
        );
    }
    private graph(target: HTMLElement, tab: string, id: string, edges: readonly Edge[]): void {
        const u = this.ui;
        const incoming = edges.filter((e) => e.to === id && e.from !== id);
        const outgoing = edges.filter((e) => e.from === id);
        target.append(
            u.element('div', tab === 'states' ? 'STATE TRANSITIONS' : 'FEATURE GRAPH', 'kicker')
        );
        target.append(u.element('h2', u.mark(id) + ' · ' + u.label(id)));
        const graph = u.element('div', '', 'graph');
        this.neighbors(graph, tab, incoming, true);
        graph.append(u.element('strong', u.mark(id) + ' · ' + u.label(id), 'focus'));
        this.neighbors(graph, tab, outgoing, false);
        target.append(graph);
    }
    private neighbors(
        target: HTMLElement,
        tab: string,
        edges: readonly Edge[],
        incoming: boolean
    ): void {
        const u = this.ui;
        const groups = new Map<string, Set<string>>();
        for (const edge of edges) {
            const id = incoming ? edge.from : edge.to;
            const captions = groups.get(id) ?? new Set<string>();
            captions.add(edge.caption);
            groups.set(id, captions);
        }
        const block = u.element('div', '', 'nodes');
        for (const [id, captions] of groups) {
            const button = u.button(u.mark(id) + ' · ' + u.label(id), () => {
                u.navigate(tab, id);
            });
            for (const caption of captions) button.append(u.element('small', caption));
            block.append(button);
        }
        const title = u.element('div', incoming ? '들어오는 연결 ↓' : '나가는 연결 ↓', 'axis');
        if (!incoming) target.append(title);
        if (groups.size === 0) block.append(u.element('p', '연결 없음'));
        target.append(block);
        if (incoming) target.append(title);
    }
}
