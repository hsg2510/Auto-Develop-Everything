import type { ReportUi } from './ui.js';
import type { ReportDetails } from './details.js';
import type { ReportSection, SectionSource } from './sections.js';
import type { TreeEntry } from './tree.js';
import type { FeatureRecord } from '@ade/contracts';

export class ReportExplorer {
    readonly #catalog = document.createElement('aside');
    readonly #panel = document.createElement('article');
    readonly #search = document.createElement('input');
    readonly #level = document.createElement('select');
    readonly #count = document.createElement('span');
    readonly #tabs = new Map<string, HTMLButtonElement>();
    #tab = 'tree';
    #selected = '';
    constructor(
        private readonly u: ReportUi,
        private readonly detail: ReportDetails,
        private readonly books: ReadonlyMap<string, SectionSource>,
        private readonly tree: readonly TreeEntry[]
    ) {
        u.navigate = (name, id) => {
            this.open(name, id);
        };
        const root = document.querySelector('#workspace');
        if (!root) throw new Error('Missing report mount');
        const grid = u.element('div', '', 'grid');
        grid.append(this.#catalog, this.#panel);
        root.append(this.navigation(), this.filters(), grid);
        for (const shortcut of document.querySelectorAll<HTMLElement>('[data-section]'))
            shortcut.addEventListener('click', () => {
                this.open('autonomy', shortcut.dataset['section'] ?? '');
            });
        this.render();
    }
    private navigation(): HTMLElement {
        const nav = this.u.element('nav');
        const titles = {
            tree: '기능 트리',
            graph: '기능 관계',
            states: '상태 전이',
            actions: '행동 기록',
            pending: '보류와 실패',
            autonomy: '자율 실행',
            insight: '심층 분석',
            // Only for a run that was given the project of the service.
            ...(this.books.has('source') ? { source: '소스' } : {}),
            evidence: '근거',
        };
        for (const [key, title] of Object.entries(titles)) {
            const button = this.u.button(title, () => {
                this.open(key, '');
            });
            button.dataset['tab'] = key;
            this.#tabs.set(key, button);
            nav.append(button);
        }
        return nav;
    }
    private filters(): HTMLElement {
        const u = this.u;
        const bar = u.element('div', '', 'bar');
        this.#search.type = 'search';
        this.#search.placeholder = '기능 검색';
        this.#search.setAttribute('aria-label', '검색');
        this.#level.setAttribute('aria-label', '근거 수준');
        this.#level.append(new Option('모든 근거 수준', ''));
        for (const [level, name] of Object.entries(u.words.levels))
            this.#level.append(new Option(name, level));
        this.#level.append(new Option('미실행 기능', 'pending'));
        this.#count.setAttribute('aria-live', 'polite');
        this.#search.addEventListener('input', () => {
            this.#catalog.scrollTop = 0;
            this.render();
        });
        this.#level.addEventListener('change', () => {
            this.#catalog.scrollTop = 0;
            this.render();
        });
        bar.append(this.#search, this.#level, this.#count);
        return bar;
    }
    private open(name: string, id: string): void {
        this.#tab = name;
        this.#selected = id;
        this.#search.value = '';
        this.#level.value = '';
        this.render();
        const focused = this.#catalog.querySelector('[aria-current=true]');
        if (!id) this.#catalog.scrollTop = 0;
        else if (focused)
            this.#catalog.scrollTop =
                focused.getBoundingClientRect().top -
                this.#catalog.getBoundingClientRect().top +
                this.#catalog.scrollTop -
                56;
        if (id) this.reveal(id.split(':').at(-1) ?? id);
    }
    private reveal(id: string): void {
        const records = this.#panel.querySelectorAll<HTMLElement>('[data-id]');
        const record = [...records].find((item) => item.dataset['id'] === id);
        const target = record ?? this.#panel;
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
    }
    private matches(...terms: string[]): boolean {
        return terms.join(' ').toLowerCase().includes(this.#search.value.trim().toLowerCase());
    }
    private render(): void {
        this.#catalog.replaceChildren();
        this.#panel.replaceChildren();
        this.#panel.scrollTop = 0;
        this.#level.hidden = this.#tab !== 'tree' && this.#tab !== 'graph';
        this.#catalog.hidden = !['tree', 'graph', 'states', ...this.books.keys()].includes(
            this.#tab
        );
        this.#search.placeholder = (this.#tabs.get(this.#tab)?.textContent ?? '') + ' 검색';
        for (const [name, button] of this.#tabs)
            button.setAttribute('aria-pressed', String(name === this.#tab));
        const book = this.books.get(this.#tab);
        const count = book ? this.sections(book) : this.page();
        this.#count.textContent = book?.collected === false ? '미수집' : String(count) + '건';
        // Sections explain by themselves why they are empty.
        if (count === 0 && !(book && this.#panel.hasChildNodes()))
            this.#panel.append(this.u.element('p', '표시할 항목이 없습니다.', 'empty'));
    }
    private page(): number {
        switch (this.#tab) {
            case 'tree':
            case 'graph': {
                return this.features();
            }
            case 'states': {
                return this.states();
            }
            case 'actions': {
                return this.activity(false);
            }
            case 'pending': {
                return this.activity(true);
            }
            default: {
                return this.evidence();
            }
        }
    }
    private row(id: string, sub: string, level = ''): HTMLElement {
        const name = this.u.element('span', this.u.label(id));
        if (sub) name.append(this.u.element('small', sub));
        return this.entry(id, [
            this.u.element('code', this.u.mark(id)),
            name,
            this.u.element('em', level),
        ]);
    }
    private entry(id: string, content: readonly HTMLElement[]): HTMLElement {
        const button = this.u.button(
            '',
            () => {
                this.#selected = id;
                this.render();
                const current = this.#catalog.querySelector('[aria-current=true]');
                if (current instanceof HTMLElement) current.focus({ preventScroll: true });
                if (globalThis.innerWidth < 760) this.#panel.scrollIntoView({ block: 'start' });
            },
            'entry'
        );
        button.setAttribute('aria-current', String(this.#selected === id));
        button.append(...content);
        return button;
    }
    private filter(f: FeatureRecord): boolean {
        const level = this.#level.value;
        const include =
            level === 'pending'
                ? !f.levels.includes('Executed')
                : !level || new Set<string>(f.levels).has(level);
        return (
            include &&
            this.matches(
                f.name,
                f.category,
                f.description,
                this.u.mark(f.id),
                f.id,
                ...f.aliases,
                ...f.inputs
            )
        );
    }
    private features(): number {
        const u = this.u;
        const list = u.data.features.filter((f) => this.filter(f));
        const selected = list.find((f) => f.id === this.#selected) ?? list[0];
        if (!selected) return 0;
        this.#selected = selected.id;
        if (list.length === u.data.features.length && this.#tab === 'tree') this.groups();
        else
            for (const f of list)
                this.#catalog.append(
                    this.row(f.id, f.context || f.category, u.words.levels[u.status(f)])
                );
        if (this.#tab === 'graph') this.detail.relationships(this.#panel, selected);
        else this.detail.feature(this.#panel, selected);
        return list.length;
    }
    private groups(): void {
        const groups = new Map<string, HTMLElement>();
        for (const entry of this.tree) {
            const title = this.u.features.get(entry.id)?.category ?? '기타';
            let group = groups.get(title);
            if (!group) {
                group = this.u.element('details');
                group.setAttribute('open', '');
                group.append(this.u.element('summary', title));
                groups.set(title, group);
                this.#catalog.append(group);
            }
            this.branch(group, entry);
        }
    }
    private branch(parent: HTMLElement, entry: TreeEntry): void {
        const f = this.u.features.get(entry.id);
        if (!f) return;
        const u = this.u;
        parent.append(
            this.row(f.id, entry.reference ? '공유 기능 ↗' : f.context, u.words.levels[u.status(f)])
        );
        if (entry.children.length === 0) return;
        const children = u.element('div', '', 'children');
        for (const child of entry.children) this.branch(children, child);
        parent.append(children);
    }
    private states(): number {
        const u = this.u;
        const list = u.data.states.filter((s) =>
            this.matches(u.label(s.id), u.mark(s.id), s.template, s.id, ...s.instances)
        );
        const selected = list.find((s) => s.id === this.#selected) ?? list[0];
        if (!selected) return 0;
        this.#selected = selected.id;
        for (const s of list) this.#catalog.append(this.row(s.id, s.template));
        this.detail.state(this.#panel, selected);
        return list.length;
    }
    private sections(book: SectionSource): number {
        const u = this.u;
        const found = book.sections().map((section) => {
            const named = this.matches(section.title);
            const items = section.items.filter((item) => named || this.matches(item.textContent));
            return { section, items, shown: named || items.length > 0 };
        });
        const list = found.filter((entry) => entry.shown);
        const key = this.#selected.split(':')[0];
        const selected = list.find((entry) => entry.section.key === key) ?? list[0];
        if (!selected) return 0;
        this.#selected = selected.section.key;
        for (const { section, items } of list) {
            const some = items.length !== section.items.length;
            const note = some ? String(items.length) + '건' : section.note;
            this.#catalog.append(
                this.entry(section.key, [
                    u.element('span', section.title),
                    u.element('em', note, section.urgent ? 'warning' : ''),
                ])
            );
        }
        this.section(book, selected.section, selected.items);
        return list.reduce((total, entry) => total + entry.items.length, 0);
    }
    private section(
        book: SectionSource,
        section: ReportSection,
        items: readonly HTMLElement[]
    ): void {
        const u = this.u;
        this.#panel.append(
            u.element('div', book.kicker, 'kicker'),
            u.element('h2', section.title),
            u.element('p', section.about)
        );
        if (!book.collected) {
            const reason =
                '이 실행을 기록한 버전은 이 항목을 수집하지 않았습니다. 0건이나 성공을 뜻하지 않습니다.';
            const box = u.element('div', '', 'facts');
            box.append(u.element('strong', '미수집'), u.element('p', reason));
            this.#panel.append(box);
            return;
        }
        this.#panel.append(...section.intro, ...items);
        if (section.items.length === 0) this.#panel.append(u.element('p', section.empty, 'empty'));
    }
    private activity(issues: boolean): number {
        const u = this.u;
        let count = 0;
        for (const a of u.data.attempts) {
            if (issues && a.status === 'Observed') continue;
            const reason = a.reason === null ? '' : u.words.reason(a.reason) + ' ' + a.reason;
            const described = [u.action(a.actionId), ...this.detail.describe(a)];
            if (!this.matches(...described, a.kind, a.status, reason, a.id)) continue;
            this.detail.attempt(this.#panel, a);
            count++;
        }
        if (!issues) return count;
        for (const p of u.data.pending) {
            const reason = u.words.reason(p.reason);
            if (!this.matches(u.action(p.actionId), reason, p.reason, u.label(p.stateId))) continue;
            const row = u.element('div', '', 'row');
            row.append(
                u.element('strong', u.action(p.actionId)),
                u.element('p', reason, 'warning'),
                u.link('states', p.stateId)
            );
            for (const request of u.blocking([p.stateId], [p.actionId]))
                row.append(u.request(request));
            this.#panel.append(row);
            count++;
        }
        return count;
    }
    private evidence(): number {
        const u = this.u;
        const gallery = u.element('div', '', 'gallery');
        const list = u.data.evidence.filter((e) =>
            this.matches(e.kind, e.id, e.path, u.words.proofs[e.kind])
        );
        for (const e of list) {
            const card = u.element('div');
            card.append(u.proof(e.id, true), u.element('small', e.id));
            const state = u.data.states.find((s) => s.evidenceIds.includes(e.id));
            if (state) card.append(u.link('states', state.id));
            gallery.append(card);
        }
        this.#panel.append(gallery);
        return list.length;
    }
}
