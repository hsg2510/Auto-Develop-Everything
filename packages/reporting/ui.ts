import type {
    ReportView,
    FeatureRecord,
    UIState,
    ActionSpec,
    Attempt,
    Evidence,
    InterventionRecord,
    Level,
    RequirementRecord,
    ResourceRecord,
} from '@ade/contracts';
import type { ReportLabels } from './labels.js';

export type Tone = '' | 'good' | 'wait';
export type Badge = readonly [label: string, tone: Tone];

/** Portable DOM helpers. The emitted class runs under file:// without dependencies. */
export class ReportUi {
    readonly features = new Map<string, FeatureRecord>();
    readonly states = new Map<string, UIState>();
    readonly actions = new Map<string, ActionSpec>();
    readonly attempts = new Map<string, Attempt>();
    readonly evidence = new Map<string, Evidence>();
    readonly ordinal = new Map<string, number>();
    navigate: (tab: string, id: string) => void = () => {
        throw new Error('Navigation unavailable');
    };
    /** Address of a stored file. Captures inside the report have one of their own. */
    source: (evidenceId: string) => string = (id) => this.evidence.get(id)?.path ?? '';
    constructor(
        readonly data: ReportView,
        readonly words: ReportLabels
    ) {
        for (const [i, f] of data.features.entries()) {
            this.features.set(f.id, f);
            this.ordinal.set(f.id, i + 1);
        }
        for (const [i, s] of data.states.entries()) {
            this.states.set(s.id, s);
            this.ordinal.set(s.id, i + 1);
            for (const a of s.observation.actions) this.actions.set(a.id, a);
        }
        for (const [i, a] of data.attempts.entries()) {
            this.attempts.set(a.id, a);
            this.ordinal.set(a.id, i + 1);
        }
        for (const e of data.evidence) this.evidence.set(e.id, e);
    }
    /** Icon fonts use characters that only their own font can draw. Here they would be boxes. */
    legible(text: string): string {
        return text.replaceAll(/\p{Co}/gu, '');
    }
    element<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        label = '',
        css = ''
    ): HTMLElementTagNameMap[K] {
        const el = document.createElement(tag);
        el.className = css;
        el.textContent = this.legible(label);
        return el;
    }
    button(label: string, handle: () => void, css = ''): HTMLButtonElement {
        const button = this.element('button', label, css);
        button.type = 'button';
        button.addEventListener('click', handle);
        return button;
    }
    mark(id: string): string {
        const prefix = this.features.has(id) ? 'F' : this.attempts.has(id) ? 'A' : 'S';
        return prefix + String(this.ordinal.get(id) ?? 0).padStart(2, '0');
    }
    label(id: string): string {
        const f = this.features.get(id);
        if (f) return f.name;
        const a = this.attempts.get(id);
        if (a) return this.action(a.actionId);
        const s = this.states.get(id);
        if (!s) return id;
        const { dialogs, headings, title } = s.observation;
        return dialogs.at(-1) ?? headings[0] ?? (title || s.template);
    }
    link(tab: string, id: string): HTMLButtonElement {
        return this.refer(tab, id, this.mark(id) + ' · ' + this.label(id));
    }
    refer(tab: string, id: string, label: string): HTMLButtonElement {
        return this.button(
            label,
            () => {
                this.navigate(tab, id);
            },
            'link'
        );
    }
    heading(target: HTMLElement, title: string): void {
        target.append(this.element('h3', title));
    }
    field(target: HTMLElement, title: string, values: readonly (string | Node)[]): void {
        if (values.length === 0) return;
        const dl = this.element('dl');
        dl.append(this.element('dt', title));
        const dd = this.element('dd');
        for (const value of new Set(values))
            dd.append(typeof value === 'string' ? this.element('div', value) : value);
        dl.append(dd);
        target.append(dl);
    }
    badges(target: HTMLElement, badges: readonly Badge[]): void {
        const wrap = this.element('div', '', 'badges');
        for (const [label, tone] of badges) wrap.append(this.element('span', label, tone));
        target.append(wrap);
    }
    /** A titled block that links elsewhere in the report can point to. */
    record(id: string, title: string, badges: readonly Badge[]): HTMLElement {
        const box = this.element('section', '', 'record');
        box.dataset['id'] = id;
        box.append(this.element('h3', title));
        if (badges.length > 0) this.badges(box, badges);
        return box;
    }
    /** Remembers how far parts are scrolled. Taking them off the page would lose it. */
    hold(root: HTMLElement, parts: string): () => void {
        const places = [...root.querySelectorAll(parts)].map(
            (part) => [part, part.scrollLeft, part.scrollTop] as const
        );
        return () => {
            for (const [part, left, top] of places) part.scrollTo(left, top);
        };
    }
    /** Keeps the first entries visible and folds a long remainder. */
    folded(target: HTMLElement, items: readonly HTMLElement[], limit: number, unit: string): void {
        target.append(...items.slice(0, limit));
        if (items.length <= limit) return;
        const more = this.element('details');
        const rest = String(items.length - limit);
        more.append(this.element('summary', '나머지 ' + rest + unit), ...items.slice(limit));
        target.append(more);
    }
    status(f: FeatureRecord): Level {
        const levels: Level[] = ['Verified', 'Reproduced', 'Observed', 'Executed', 'Discovered'];
        return levels.find((l) => f.levels.includes(l)) ?? 'Inferred';
    }
    action(id: string): string {
        const a = this.actions.get(id);
        if (!a) return id === 'seed' ? '시작 페이지 열기' : id;
        return [a.name, this.gesture(id), a.option ?? a.key].filter(Boolean).join(' · ');
    }
    gesture(id: string): string {
        const kinds = {
            click: '클릭',
            hover: '마우스 올리기',
            fill: '입력',
            select: '선택',
            press: '키 입력',
            scroll: '스크롤',
        };
        const a = this.actions.get(id);
        return a ? kinds[a.kind] : '';
    }
    /** How the control is called, even if the page gives it no name. */
    named(id: string): string {
        const a = this.actions.get(id);
        if (!a) return this.action(id);
        if (a.name === '[private]') return '이름을 가린 항목';
        const roles = new Map([
            ['link', '링크'],
            ['button', '버튼'],
        ]);
        const name = this.legible(a.name).trim();
        if (name === '' || name === a.role || name === 'generic')
            return '이름 없는 ' + (roles.get(a.role) ?? '영역');
        const choice = a.option ?? (a.kind === 'press' ? a.key : undefined);
        return choice === undefined ? name : name + ' · ' + choice;
    }
    /** The article, row or form around a control. It tells controls of the same name apart. */
    place(id: string): string {
        const inner = this.actions.get(id)?.context.split(' / ').at(-1) ?? '';
        const [, name = ''] = /^(?:article|section|form|row|tr|li) (.{1,40})$/u.exec(inner) ?? [];
        return name.includes('[private]') || this.named(id).includes(name) ? '' : name;
    }
    waiting(request: InterventionRecord): boolean {
        return request.status !== 'Resolved' && request.status !== 'Cancelled';
    }
    /** Open requests that hold back one of the controls on one of the screens. */
    blocking(stateIds: readonly string[], actionIds: readonly string[]): InterventionRecord[] {
        const requests = this.data.autonomy?.interventions ?? [];
        return requests.filter(
            (r) =>
                this.waiting(r) &&
                r.affected.some(
                    (entry) =>
                        stateIds.includes(entry.stateId) && actionIds.includes(entry.actionId)
                )
        );
    }
    request(r: InterventionRecord): HTMLButtonElement {
        const label = this.words.kinds[r.kind] + ' · ' + this.words.requests[r.status];
        return this.refer('autonomy', 'interventions:' + r.id, label);
    }
    resource(r: ResourceRecord): HTMLButtonElement {
        const label = this.words.brief(r.kind) + ' · ' + r.marker;
        return this.refer('autonomy', 'resources:' + r.id, label);
    }
    requirement(r: RequirementRecord): HTMLButtonElement {
        const label =
            '데이터 · ' + this.words.brief(r.subject) + ' · ' + this.words.needs[r.status];
        return this.refer('autonomy', 'requirements:' + r.id, label);
    }
    path(target: HTMLElement, path: readonly string[]): void {
        const wrap = this.element('ol', '', 'route');
        wrap.append(this.element('li', '시작'));
        for (const id of path) wrap.append(this.element('li', this.action(id)));
        target.append(wrap);
    }
    proof(id: string, preview: boolean): HTMLElement {
        const e = this.evidence.get(id);
        if (!e || e.missing === true) return this.element('span', '근거 누락 · ' + id, 'warning');
        const a = this.element('a', '', 'proof');
        a.href = e.path;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = e.id + ' · SHA-256 ' + e.sha256;
        const picture = e.kind === 'screenshot';
        if (preview && picture) {
            const image = this.element('img');
            image.alt = '마스킹한 탐색 화면';
            image.loading = 'lazy';
            image.src = this.source(e.id);
            a.append(image);
        }
        a.append(this.words.proofs[e.kind] + ' ↗ ' + e.sha256.slice(0, 8));
        return a;
    }
    proofs(target: HTMLElement, ids: readonly string[]): void {
        if (ids.length === 0) return;
        const [first, ...rest] = ids.toSorted(
            (a, b) =>
                Number(this.evidence.get(b)?.kind === 'screenshot') -
                Number(this.evidence.get(a)?.kind === 'screenshot')
        );
        if (first !== undefined) target.append(this.proof(first, true));
        if (rest.length === 0) return;
        const more = this.element('details');
        more.append(this.element('summary', '다른 근거 ' + String(rest.length) + '개'));
        for (const id of rest) more.append(this.proof(id, false));
        target.append(more);
    }
}
