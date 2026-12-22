import type {
    ConditionRule,
    DesignProfile,
    EntityModel,
    Factor,
    HypothesisRecord,
    Insight,
    LiveFinding,
    Route,
    Trial,
    VisualFinding,
} from '@ade/contracts';
import type { ReportSection, SectionSource, SectionText } from './sections.js';
import type { ReportUi, Tone } from './ui.js';

interface Outline extends SectionText {
    readonly items: (insight: Insight) => HTMLElement[];
    readonly intro?: (insight: Insight) => HTMLElement[];
}

/** What the records add up to: conditions, drawn shapes, live regions, data, looks and routes. */
export class ReportInsight implements SectionSource {
    readonly kicker = 'INSIGHT';
    readonly #outline: readonly Outline[] = [
        {
            key: 'conditions',
            title: '복합 조건',
            about: '여러 설정이 함께 맞아야 쓸 수 있는 컨트롤입니다. 설정을 하나씩 빼며 확인했습니다.',
            empty: '여러 설정이 필요한 컨트롤을 찾지 못했습니다.',
            items: ({ conditions }) => conditions.map((rule) => this.condition(rule)),
        },
        {
            key: 'visuals',
            title: '그림 속 조작',
            about: 'Canvas에 그려진 도형입니다. 빈 곳을 눌렀을 때와 결과가 다른 도형만 동작한다고 봅니다.',
            empty: 'Canvas에서 찾은 도형이 없습니다. 도형을 읽지 않던 이전 버전의 실행도 비어 있습니다.',
            items: ({ visuals }) => this.byStatus(visuals).map((found) => this.visual(found)),
        },
        {
            key: 'live',
            title: '실시간 영역',
            about: '누르지 않아도 스스로 바뀌는 영역입니다. 행동의 결과와 구분했습니다.',
            empty: '스스로 바뀌는 영역이 없습니다. 이를 구분하지 않던 이전 버전의 실행도 비어 있습니다.',
            items: ({ live }) => live.map((region) => this.region(region)),
        },
        {
            key: 'entities',
            title: '도메인 모델',
            about: '저장하는 양식과 컨트롤 이름에서 정리한 데이터입니다. 서비스의 실제 구조와 다를 수 있습니다.',
            empty: '데이터를 저장하는 양식을 찾지 못했습니다.',
            items: ({ entities }) => entities.map((entity) => this.entity(entity)),
        },
        {
            key: 'designs',
            title: '시각 디자인',
            about: '화면에 보이는 요소가 실제로 쓰는 스타일입니다. 창 크기와 언어별로 나눴습니다.',
            empty: '스타일을 측정한 화면이 없습니다. 측정하지 않던 이전 버전의 실행도 비어 있습니다.',
            items: ({ designs }) => designs.map((design, index) => this.design(design, index)),
        },
        {
            key: 'routes',
            title: '최단 경로',
            about: '시작 화면에서 기능까지 가는 가장 짧은 길입니다. 가는 도중에 데이터를 바꾸는 행동은 넣지 않습니다.',
            empty: '기능까지 가는 경로가 없습니다.',
            intro: ({ routes }) => [this.saved(routes)],
            items: ({ routes }) =>
                routes
                    .toSorted((a, b) => this.saving(b) - this.saving(a))
                    .map((route) => this.route(route)),
        },
    ];
    #sections: readonly ReportSection[] | undefined;
    constructor(private readonly ui: ReportUi) {}
    get collected(): boolean {
        return this.ui.data.insight !== undefined;
    }
    sections(): readonly ReportSection[] {
        this.#sections ??= this.#outline.map(({ items, intro, ...text }) => {
            const { insight } = this.ui.data;
            if (!insight) return { ...text, note: '미수집', urgent: false, intro: [], items: [] };
            const found = items(insight);
            const note = String(found.length) + '건';
            return { ...text, note, urgent: false, intro: intro?.(insight) ?? [], items: found };
        });
        return this.#sections;
    }
    private feature(id: string | null): Node[] {
        return id === null ? [] : [this.ui.link('tree', id)];
    }
    private attempts(ids: readonly string[]): HTMLElement {
        const list = this.ui.element('div');
        const links = ids.map((id) => this.ui.link('actions', id));
        this.ui.folded(list, links, 2, '번');
        return list;
    }

    private condition(rule: ConditionRule): HTMLElement {
        const u = this.ui;
        const supported = rule.status === 'Supported';
        const box = u.record(rule.id, rule.name, [
            [u.words.conditions[rule.status], supported ? 'good' : 'wait'],
            [rule.reproduced ? '다시 해도 같은 결과' : '재현 전', rule.reproduced ? 'good' : ''],
        ]);
        u.field(
            box,
            '필요한 설정',
            rule.factors.map((factor) => u.words.factor(factor))
        );
        u.field(box, '맞지 않으면', [u.words.otherwise[rule.otherwise]]);
        u.field(box, '있는 화면', [rule.template + ' · ' + rule.role]);
        u.field(box, '기능', this.feature(rule.featureId));
        const trials = u.element('ol', '', 'steps');
        for (const trial of rule.trials) trials.append(this.trial(trial, rule.factors));
        u.field(box, '확인한 조합', [trials]);
        return box;
    }
    private trial(trial: Trial, factors: readonly Factor[]): HTMLElement {
        const u = this.ui;
        const line = u.element('li');
        const result = trial.available ? '사용할 수 있음' : '사용할 수 없음';
        const [state] = trial.stateIds;
        line.append(
            u.element('strong', u.words.trial(trial, factors)),
            u.element('small', result + ' · ' + String(trial.attemptIds.length) + '번 확인')
        );
        if (state !== undefined) line.append(u.link('states', state));
        line.append(this.attempts(trial.attemptIds));
        return line;
    }

    private byStatus(visuals: readonly VisualFinding[]): readonly VisualFinding[] {
        const order = ['Confirmed', 'Candidate', 'Inert'];
        return visuals.toSorted((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    }
    private visual(found: VisualFinding): HTMLElement {
        const u = this.ui;
        const { status, name, surface, technique } = found;
        const tones = { Confirmed: 'good', Candidate: 'wait', Inert: '' } as const;
        const box = u.record(found.actionId, name, [[u.words.visuals[status], tones[status]]]);
        box.append(this.plan(found));
        u.field(box, '그림', [surface + ' · ' + u.words.techniques[technique]]);
        u.field(box, '관찰한 결과', found.effects);
        const reason = found.reason === null ? '아직 눌러 보지 않음' : u.words.reason(found.reason);
        u.field(box, '확인 못 한 이유', status === 'Candidate' ? [reason] : []);
        u.field(box, '화면', [u.link('states', found.stateId)]);
        u.field(box, '기능', this.feature(found.featureId));
        if (found.attemptIds.length > 0) u.field(box, '시도', [this.attempts(found.attemptIds)]);
        u.proofs(box, found.evidenceIds);
        return box;
    }
    /** Where the shape is on its canvas. The picture itself is never part of a report. */
    private plan({ area, tone }: VisualFinding): HTMLElement {
        const plan = this.ui.element('div', '', 'plan');
        plan.setAttribute('aria-hidden', 'true');
        const spot = this.ui.element('i');
        for (const [side, share] of [
            ['left', area.x],
            ['top', area.y],
            ['width', area.width],
            ['height', area.height],
        ] as const)
            spot.style[side] = String(share * 100) + '%';
        this.paint(spot, tone);
        plan.append(spot);
        return plan;
    }
    private paint(target: HTMLElement, color: string): void {
        if (/^#[\da-f]{6}$/.test(color)) target.style.background = color;
    }

    private region({ name, source, change, template, role, stateIds }: LiveFinding): HTMLElement {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        row.append(u.element('strong', name), u.element('p', template + ' · ' + role));
        u.badges(row, [
            [u.words.liveSources[source], ''],
            [u.words.liveChanges[change], ''],
        ]);
        u.folded(
            row,
            stateIds.map((id) => u.link('states', id)),
            2,
            '개 상태'
        );
        return row;
    }

    private entity(entity: EntityModel): HTMLElement {
        const u = this.ui;
        const box = u.record(entity.id, entity.name, [
            ['항목 ' + String(entity.fields.length) + '개', ''],
            ['작업 ' + String(entity.operations.length) + '개', ''],
        ]);
        const fields = u.element('div');
        for (const field of entity.fields) fields.append(this.field(field));
        u.field(box, '항목', entity.fields.length > 0 ? [fields] : []);
        const operations = u.element('div');
        for (const { effect, featureId, observed } of entity.operations) {
            const row = u.element('div');
            const state = observed ? ' · 결과를 봄' : ' · 실행하지 않음';
            row.append(u.words.effects[effect] + state + ' ', u.link('tree', featureId));
            operations.append(row);
        }
        u.field(box, '할 수 있는 일', entity.operations.length > 0 ? [operations] : []);
        u.field(box, 'AI 추론', entity.guesses);
        u.proofs(box, entity.evidenceIds);
        return box;
    }
    private field({ name, type, required, options, rules }: EntityModel['fields'][number]) {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        row.append(
            u.element('strong', name),
            u.element('small', [type, ...(required ? ['필수'] : [])].join(' · '))
        );
        if (options.length > 0) row.append(u.element('p', '선택지 · ' + options.join(', ')));
        const tones: Record<HypothesisRecord['status'], Tone> = {
            Proposed: '',
            Supported: 'good',
            Refuted: 'wait',
        };
        for (const { rule, status } of rules) {
            row.append(u.element('p', rule));
            u.badges(row, [[u.words.hypotheses[status], tones[status]]]);
        }
        return row;
    }

    private design(design: DesignProfile, index: number): HTMLElement {
        const u = this.ui;
        const { view, language, stateIds, colors, typography } = design;
        const size = String(view.width) + ' × ' + String(view.height);
        const count = '화면 ' + String(stateIds.length) + '개에서 측정';
        const box = u.record('design-' + String(index), size + ' · ' + language, [[count, '']]);
        const swatches = u.element('div', '', 'swatches');
        for (const { value, uses } of colors) {
            const swatch = u.element('div');
            const chip = u.element('i');
            this.paint(chip, value.color);
            const about = u.words.paints[value.paints] + ' ' + String(uses) + '회';
            swatch.append(chip, u.element('code', value.color), u.element('small', about));
            swatches.append(swatch);
        }
        u.field(box, '색', colors.length > 0 ? [swatches] : []);
        const texts = typography.map((item) => u.element('div', u.words.typeface(item)));
        const list = u.element('div');
        u.folded(list, texts, 8, '개');
        u.field(box, '글자', texts.length > 0 ? [list] : []);
        u.field(box, '간격', this.amounts(design.spacing));
        u.field(box, '모서리', this.amounts(design.radii));
        const motions = design.motions.map((item) => item.value + ' · ' + String(item.uses) + '회');
        u.field(box, '전환', motions);
        return box;
    }
    private amounts(items: DesignProfile['spacing']): string[] {
        const words = items.map(({ value, uses }) => String(value) + 'px (' + String(uses) + '회)');
        return words.length === 0 ? [] : [words.join(', ')];
    }

    private saving({ steps, discovered }: Route): number {
        return discovered - steps.length;
    }
    private saved(routes: readonly Route[]): HTMLElement {
        const shorter = routes.filter((route) => this.saving(route) > 0);
        const box = this.ui.element('div', '', 'facts');
        const count = String(shorter.length) + '개 · 전체 ' + String(routes.length) + '개';
        this.ui.field(box, '더 짧은 길', [count]);
        return box;
    }
    private route(route: Route): HTMLElement {
        const u = this.ui;
        const row = u.element('div', '', 'row');
        const { featureId, steps, discovered, role, walked } = route;
        const length = String(steps.length) + '단계';
        const before =
            this.saving(route) > 0 ? ' (처음 찾은 길 ' + String(discovered) + '단계)' : '';
        const basis = walked ? '이 순서로 실행함' : '관찰한 이동을 이어 붙임';
        const way = u.element('ol', '', 'route');
        way.append(u.element('li', '시작'), ...steps.map(({ name }) => u.element('li', name)));
        row.append(
            u.link('tree', featureId),
            u.element('small', [length + before, basis, role].join(' · ')),
            way
        );
        return row;
    }
}
