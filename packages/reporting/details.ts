import type { SourceDigest } from './digest.js';
import type { ReportSection, SectionSource } from './sections.js';
import type { ReportUi } from './ui.js';
import type {
    Pending,
    Attempt,
    ExperimentRecord,
    FeatureRecord,
    RequirementRecord,
    ResourceRecord,
    Transition,
    UIState,
} from '@ade/contracts';

type Edge = Readonly<{ from: string; to: string; caption: string }>;

export class ReportDetails {
    constructor(
        private readonly ui: ReportUi,
        private readonly digest: SourceDigest | undefined
    ) {}
    feature(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        target.append(
            u.element('div', u.mark(f.id) + '   /   ' + f.category, 'kicker'),
            u.element('h2', f.name),
            u.element('p', f.description)
        );
        const badges = u.element('div', '', 'badges');
        for (const level of f.levels)
            badges.append(u.element('span', u.words.levels[level], level));
        target.append(badges);
        this.blocked(target, f);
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
        this.experiments(target, f);
        this.claims(target, f);
        u.heading(target, '화면과 근거');
        u.proofs(target, f.evidenceIds);
    }
    private fields(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        u.field(target, '검증 결과', [f.verdict === 'UNCHECKED' ? '기준 미적용' : f.verdict]);
        u.field(target, '확인한 역할', this.roles(f));
        u.field(target, '선행 조건', this.conditions(f));
        const data = this.resources(f).map((r) => u.resource(r));
        u.field(target, '테스트 데이터', data);
        u.field(target, '입력', f.inputs);
        u.field(target, '제약', f.constraints);
        u.field(target, '예상 효과', f.expectedEffects);
        u.field(target, '관찰 결과', f.observedEffects);
        u.field(target, '부수 효과', f.sideEffects);
        u.field(target, '다른 이름', f.aliases);
        for (const [name, values] of this.digest?.feature(f.id)?.lines ?? [])
            u.field(target, '코드 · ' + name, values);
    }
    private blocked(target: HTMLElement, f: FeatureRecord): void {
        const u = this.ui;
        const requests = u.blocking(f.stateIds, f.actionIds);
        if (requests.length === 0) return;
        const box = u.element('div', '', 'notice');
        box.append(
            u.element('strong', '이 기능을 막고 있는 요청 ' + String(requests.length) + '건')
        );
        for (const request of requests)
            box.append(u.element('p', u.words.reason(request.reason)), u.request(request));
        target.append(box);
    }
    private roles(f: FeatureRecord): string[] {
        const { autonomy, scope } = this.ui.data;
        if (!autonomy) return ['미수집'];
        if (f.roles === undefined || f.roles.length === 0) return ['기록 없음'];
        const { methods } = this.ui.words;
        return f.roles.map((role) => {
            const session = autonomy.sessions.find((s) => s.role === role);
            if (session) return role + ' · ' + methods[session.method];
            return role === scope.role ? role + ' · 시작 역할' : role;
        });
    }
    private conditions(f: FeatureRecord): (string | Node)[] {
        const u = this.ui;
        const roles = f.roles ?? [];
        const session =
            roles.length > 0 && !roles.includes(u.data.scope.role)
                ? [roles.join(', ') + ' 역할로 로그인한 상태']
                : [];
        const needs = this.requirements(f).map((r) => u.requirement(r));
        const templates = new Set(u.data.states.map((s) => s.template));
        const screens = f.preconditions.map((line) => (templates.has(line) ? '화면 ' : '') + line);
        return [...session, ...needs, ...screens];
    }
    private requirements(f: FeatureRecord): RequirementRecord[] {
        const { requirements = [] } = this.ui.data.autonomy ?? {};
        return requirements.filter((r) => r.actionId !== null && f.actionIds.includes(r.actionId));
    }
    private resources(f: FeatureRecord): ResourceRecord[] {
        const { resources = [] } = this.ui.data.autonomy ?? {};
        const attempts = this.ui.data.attempts.filter((a) => a.featureId === f.id);
        const markers = new Set(attempts.map((a) => a.marker));
        const supplied = new Set(this.requirements(f).map((r) => r.resourceId));
        return resources.filter((r) => markers.has(r.marker) || supplied.has(r.id));
    }
    private experiments(target: HTMLElement, f: FeatureRecord): void {
        const { experiments = [] } = this.ui.data.autonomy ?? {};
        const rows = experiments.filter((e) => f.actionIds.includes(e.actionId));
        if (rows.length === 0) return;
        this.ui.heading(target, '입력 경계 실험');
        const list = rows.map((e) => this.experiment(e));
        this.ui.folded(target, list, 6, '건');
    }
    experiment(e: ExperimentRecord): HTMLElement {
        const u = this.ui;
        const { expectations, outcomes, partitions } = u.words;
        const row = u.element('div', '', 'row');
        const same = e.outcome === (e.expected === 'accept' ? 'accepted' : 'rejected');
        const verdict = e.outcome === 'inconclusive' ? '결론 없음' : '예상과 다름';
        row.append(
            u.element('strong', e.field + ' · ' + partitions[e.partition]),
            u.element('small', '제약 · ' + e.constraint),
            u.element('p', '예상 ' + expectations[e.expected] + ' → 실제 ' + outcomes[e.outcome])
        );
        u.badges(row, [same ? ['예상과 일치', 'good'] : [verdict, 'wait']]);
        row.append(u.link('states', e.stateId), u.link('actions', e.attemptId));
        for (const id of e.evidenceIds) row.append(u.proof(id, false));
        return row;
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
                        u.action(item.actionId) + ' · ' + u.words.reason(item.reason),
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
                u.element('strong', item.origin + ' · ' + u.words.levels[item.level]),
                u.element('p', item.statement)
            );
            if (item.retracted !== undefined)
                row.append(u.element('p', '철회 · ' + item.retracted, 'warning'));
            for (const id of item.evidenceIds) row.append(u.proof(id, false));
            more.append(row);
        }
        target.append(more);
    }
    /** One section of a record, with those of its items that were searched for. */
    section(
        target: HTMLElement,
        book: SectionSource,
        { section, items }: { readonly section: ReportSection; readonly items: readonly Node[] }
    ): void {
        const u = this.ui;
        target.append(
            u.element('div', book.kicker, 'kicker'),
            u.element('h2', section.title),
            u.element('p', section.about)
        );
        if (!book.collected) {
            const reason =
                '이 실행을 기록한 버전은 이 항목을 수집하지 않았습니다. 0건이나 성공을 뜻하지 않습니다.';
            const box = u.element('div', '', 'facts');
            box.append(u.element('strong', '미수집'), u.element('p', reason));
            target.append(box);
            return;
        }
        target.append(...section.intro, ...items);
        if (section.items.length === 0) target.append(u.element('p', section.empty, 'empty'));
    }
    /** A control that was left alone, and what it waits for. */
    held(target: HTMLElement, { stateId, actionId, reason }: Pending): void {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        row.append(
            u.element('strong', u.action(actionId)),
            u.element('p', u.words.reason(reason), 'warning'),
            u.link('states', stateId)
        );
        for (const request of u.blocking([stateId], [actionId])) row.append(u.request(request));
        target.append(row);
    }
    attempt(target: HTMLElement, a: Attempt): void {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        row.dataset['id'] = a.id;
        const transition = u.data.transitions.find((t) => t.attemptId === a.id);
        row.append(u.element('strong', u.action(a.actionId)));
        for (const line of this.describe(a)) row.append(u.element('small', line));
        const doubt = u.words.doubt(a.status);
        if (doubt !== '') row.append(u.element('p', doubt, 'warning'));
        if (a.from !== null) row.append(u.link('states', a.from));
        if (transition)
            row.append(
                ' → ',
                u.link('states', transition.to),
                u.element('p', transition.effect || '변화 미감지')
            );
        if (a.reason !== null) row.append(u.element('p', u.words.reason(a.reason), 'warning'));
        if (a.featureId !== null) row.append(u.link('tree', a.featureId));
        for (const id of a.evidenceIds) row.append(u.proof(id, false));
        target.append(row);
    }
    /** What was tried and in which session, for a row and for the search box. */
    describe(a: Attempt): string[] {
        const { tasks, attempts } = this.ui.words;
        const context: string[] = [];
        if (a.role !== undefined) context.push('역할 ' + a.role);
        if (a.workerId !== undefined) context.push('Worker ' + a.workerId);
        if (a.input) context.push('입력 ' + this.ui.words.input(a.input));
        const marker = a.marker ?? a.input?.marker;
        if (marker !== undefined) context.push('표식 ' + marker);
        const kind = [this.ui.mark(a.id), tasks[a.kind], attempts[a.status]].join(' · ');
        return context.length > 0 ? [kind, context.join(' · ')] : [kind];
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
        this.session(target, s);
        u.path(target, s.path);
        this.scenarios(target, s);
        u.heading(target, '이 화면의 기능');
        for (const feature of u.data.features)
            if (feature.stateIds.includes(s.id)) target.append(u.link('tree', feature.id));
        u.heading(target, '화면과 근거');
        u.proofs(target, s.evidenceIds);
    }
    private session(target: HTMLElement, s: UIState): void {
        const u = this.ui;
        const { autonomy, scope } = u.data;
        if (!autonomy) return;
        const { access, notices } = s.observation;
        u.field(target, '세션 역할', [s.role ?? scope.role]);
        u.field(target, '로그인 상태', access ? [u.words.access[access.kind]] : []);
        u.field(target, '화면 안내', notices ?? []);
        const needs = autonomy.requirements.filter((r) => r.stateId === s.id);
        const links = needs.map((r) => u.requirement(r));
        u.field(target, '필요한 데이터', links);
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
