import type { ReportUi } from './ui.js';
import type { ReportDetails } from './details.js';
import type { SectionSource } from './sections.js';
import type { FlowScreen } from './flow.js';
import type { ReportScreen } from './screen.js';
import type { ReportStory } from './story.js';
import type { TreeEntry } from './tree.js';
import type { Job } from './catalog.js';
import type { ReportFunction } from './function.js';
import type { ReportAtlas } from './atlas.js';
import type { ReportOverview } from './overview.js';
import type { FeatureRecord } from '@ade/contracts';

interface Views {
    readonly story: ReportStory;
    readonly screen: ReportScreen;
    readonly overview: ReportOverview;
    readonly page: ReportFunction;
    readonly atlas: ReportAtlas;
}

/** How a list of everything was left, so that a person can go on there. */
interface Left {
    readonly height: number;
    // Moves the map and the panel beside it back to where they were.
    readonly move: () => void;
    readonly term: string;
    readonly status: string;
    readonly content: readonly ChildNode[];
}

export class ReportExplorer {
    readonly #catalog = document.createElement('aside');
    readonly #panel = document.createElement('article');
    readonly #search = document.createElement('input');
    readonly #level = document.createElement('select');
    readonly #count = document.createElement('span');
    readonly #tabs = new Map<string, HTMLButtonElement>();
    readonly #chips = document.createElement('div');
    readonly #records = document.createElement('nav');
    readonly #run = document.querySelector<HTMLElement>('#run');
    #status = '';
    readonly #left = new Map<string, Left>();
    #tab: string;
    #selected = '';
    // The place that was opened last. Without an ID, the first entry of its list is selected.
    #opened = '';
    constructor(
        private readonly u: ReportUi,
        private readonly detail: ReportDetails,
        private readonly books: ReadonlyMap<string, SectionSource>,
        private readonly tree: readonly TreeEntry[],
        private readonly map: Views
    ) {
        this.#tab = map.story.screens.length > 0 ? 'map' : 'tree';
        const start = this.#tab;
        this.#opened = start + '/';
        u.navigate = (name, id) => {
            this.open(name, id);
        };
        const root = document.querySelector('#workspace');
        if (!root) throw new Error('Missing report mount');
        const grid = u.element('div', '', 'grid');
        grid.append(this.#catalog, this.#panel);
        this.navigation();
        root.append(this.#records, ...(this.#run ? [this.#run] : []), this.filters(), grid);
        for (const shortcut of document.querySelectorAll<HTMLElement>('[data-section]'))
            shortcut.addEventListener('click', () => {
                this.open('autonomy', shortcut.dataset['section'] ?? '');
            });
        this.render();
        this.follow(start);
    }
    /** Leads to the place in the address, also when the browser goes back. */
    private follow(start: string): void {
        globalThis.addEventListener('hashchange', () => {
            // The address without a place is the one under which the report was opened.
            const [, tab = start, id = ''] = /^#([a-z]+)\/?(.*)$/u.exec(location.hash) ?? [];
            const known = decodeURIComponent(id);
            if (this.#opened === tab + '/' + known || !this.#tabs.has(tab)) return;
            this.leave();
            this.show(tab, known);
            this.restore();
        });
    }
    /** What the service offers comes first. How it was found out is kept behind one button. */
    private navigation(): void {
        const nav = this.u.element('nav');
        const records = this.u.button('탐색 기록', () => {
            this.open('tree', '');
        });
        records.dataset['tab'] = 'records';
        this.tabs(nav, { map: '지도', jobs: '기능', flow: '화면' });
        nav.append(records);
        document.querySelector('#tabs')?.append(nav);
        this.#records.className = 'records';
        this.tabs(this.#records, {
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
        });
    }
    private tabs(nav: HTMLElement, titles: Readonly<Record<string, string>>): void {
        for (const [key, title] of Object.entries(titles)) {
            const button = this.u.button(title, () => {
                this.open(key, '');
            });
            button.dataset['tab'] = key;
            this.#tabs.set(key, button);
            nav.append(button);
        }
    }
    /** Explains the marks of the first page and leaves only one kind of them. */
    private legend(): void {
        const { overview } = this.map;
        this.#chips.className = 'chips';
        this.#chips.replaceChildren();
        for (const [status, label] of Object.entries(overview.labels)) {
            const count = overview.jobs.filter((job) => job.status === status).length;
            if (count === 0) continue;
            const chip = this.u.button(label, () => {
                this.#status = this.#status === status ? '' : status;
                this.render();
            });
            chip.className = 'chip ' + status;
            chip.append(this.u.element('b', String(count)));
            chip.setAttribute('aria-pressed', String(this.#status === status));
            this.#chips.append(chip);
        }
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
            // The list shows what was found. A single function would hide it.
            if (this.#tab === 'jobs') this.#selected = '';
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
    /** Every place has an address, so that the browser can lead back to it. */
    private open(name: string, id: string): void {
        // Choosing the open list once more starts it afresh.
        if (this.#opened !== name + '/' + id) this.leave();
        this.show(name, id);
        location.hash = name + (id === '' ? '' : '/' + encodeURIComponent(id));
        if (id === '') this.restore();
    }
    /** Remembers how the map or the list of functions looks. */
    private leave(): void {
        if (this.#tab !== 'map' && (this.#tab !== 'jobs' || this.#selected !== '')) return;
        this.#left.set(this.#opened, {
            height: globalThis.scrollY,
            move: this.u.hold(this.#panel, '.canvas, .side'),
            term: this.#search.value,
            status: this.#status,
            content: [...this.#panel.childNodes],
        });
    }
    private restore(): void {
        const left = this.#left.get(this.#opened);
        if (!left) return;
        this.#left.delete(this.#opened);
        this.#search.value = left.term;
        this.#status = left.status;
        this.render();
        // The same elements again, since parts of them may be unfolded.
        this.#panel.replaceChildren(...left.content);
        left.move();
        globalThis.scrollTo(0, left.height);
    }
    private show(name: string, id: string): void {
        this.#tab = name;
        this.#selected = id;
        this.#opened = name + '/' + id;
        this.#search.value = '';
        this.#level.value = '';
        this.#status = '';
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
        for (let fold = target.closest('details'); fold; ) {
            fold.open = true;
            fold = fold.parentElement?.closest('details') ?? null;
        }
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        const inside = this.#tab === 'map' ? 'center' : 'start';
        target.scrollIntoView({ block: inside, inline: inside });
    }
    private matches(...terms: string[]): boolean {
        return terms.join(' ').toLowerCase().includes(this.#search.value.trim().toLowerCase());
    }
    private render(): void {
        this.#catalog.replaceChildren();
        this.#panel.replaceChildren();
        this.#panel.scrollTop = 0;
        this.frame();
        const book = this.books.get(this.#tab);
        const count = book ? this.sections(book) : this.page();
        const unit = new Map([
            ['jobs', '가지'],
            ['map', '개 화면'],
        ]).get(this.#tab);
        this.#count.hidden = this.#tab === 'jobs' && this.#selected !== '';
        this.#count.textContent =
            book?.collected === false ? '미수집' : String(count) + (unit ?? '건');
        // Sections explain by themselves why they are empty.
        if (count === 0 && !(book && this.#panel.hasChildNodes()))
            this.#panel.append(this.u.element('p', '표시할 항목이 없습니다.', 'empty'));
    }
    /** Shows only the controls that belong to the chosen tab. */
    private frame(): void {
        const tab = this.#tab;
        this.#level.hidden = tab !== 'tree' && tab !== 'graph';
        const listed = ['flow', 'tree', 'graph', 'states', ...this.books.keys()];
        const single = tab === 'jobs' && this.#selected !== '';
        this.#catalog.hidden = !listed.includes(tab) && !single;
        const grid = this.#catalog.parentElement;
        const plain = tab === 'flow' || tab === 'jobs' || tab === 'map';
        grid?.classList.toggle('map', plain);
        grid?.classList.toggle('jobs', tab === 'jobs');
        this.#records.hidden = plain;
        if (this.#run) this.#run.hidden = plain;
        if (tab === 'map' || (tab === 'jobs' && !single)) {
            this.legend();
            this.#search.before(this.#chips);
        } else this.#chips.remove();
        this.mark(!plain);
    }
    private mark(record: boolean): void {
        const tab = this.#tab;
        const opener = document.querySelector('[data-tab=records]');
        opener?.setAttribute('aria-expanded', String(record));
        const subjects = new Map([
            ['map', '기능·화면·버튼 이름'],
            ['jobs', '기능·화면·버튼 이름'],
            ['flow', '화면이나 기능'],
        ]);
        this.#search.placeholder =
            (subjects.get(tab) ?? this.#tabs.get(tab)?.textContent ?? '') + ' 검색';
        for (const [name, button] of this.#tabs)
            button.setAttribute('aria-pressed', String(name === tab));
    }
    private page(): number {
        switch (this.#tab) {
            case 'map': {
                return this.atlas();
            }
            case 'jobs': {
                return this.jobs();
            }
            case 'flow': {
                return this.flow();
            }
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
    /** The functions that the search and the chosen status leave. */
    private found(): ReadonlySet<Job> {
        const { overview } = this.map;
        const has = (job: Job) => this.#status === '' || job.status === this.#status;
        return new Set(
            overview.jobs.filter((job) => has(job) && this.matches(...overview.words(job)))
        );
    }
    private atlas(): number {
        const term = this.#search.value.trim();
        const all = term === '' && this.#status === '';
        const choice = { jobs: this.found(), term, all };
        // What the address opened stays closed after a search.
        if (!all) this.#selected = '';
        return this.map.atlas.render(this.#panel, choice, this.#selected);
    }
    private jobs(): number {
        const { overview, page } = this.map;
        const selected = overview.jobs.find(({ id }) => id === this.#selected);
        if (selected) {
            this.contents();
            page.render(this.#panel, selected);
            return overview.jobs.length;
        }
        this.#selected = '';
        const found = this.found();
        overview.render(this.#panel, found, this.#search.value.trim());
        return found.size;
    }
    /** All functions beside the one that is open. */
    private contents(): void {
        for (const { name, jobs } of this.map.overview.catalog.areas) {
            this.#catalog.append(this.u.element('h4', name));
            for (const job of jobs) {
                const open = () => {
                    this.open('jobs', job.id);
                };
                const entry = this.u.button(job.name, open, 'entry');
                entry.setAttribute('aria-current', String(job.id === this.#selected));
                this.#catalog.append(entry);
            }
        }
    }
    private flow(): number {
        const { story, screen } = this.map;
        const list = story.screens.filter((item) => this.matches(...story.words(item)));
        if (list.length === 0) return 0;
        const selected = list.find(({ id }) => id === this.#selected);
        if (!selected) this.#selected = '';
        this.#catalog.append(this.entry('', [this.u.element('span', '전체 흐름')]));
        this.stops(list);
        if (selected) screen.render(this.#panel, selected);
        else story.render(this.#panel, list);
        return list.length;
    }
    /** Many screens of one kind in a row, such as products, take one line. */
    private stops(list: readonly FlowScreen[]): void {
        const kind = ({ template, parent }: FlowScreen) => template + ' ' + (parent ?? '');
        const groups = Map.groupBy(list, (item) => kind(item));
        for (const item of list) {
            const same = groups.get(kind(item)) ?? [];
            if (same.length < 5) this.#catalog.append(this.stop(item));
            else if (same[0] === item) {
                const more = this.u.element('details');
                const count = String(same.length) + '개';
                more.append(this.u.element('summary', '같은 형식의 화면 ' + count));
                more.append(...same.map((other) => this.stop(other)));
                more.open = same.some(({ id }) => id === this.#selected);
                this.#catalog.append(more);
            }
        }
    }
    private stop({ id, name, depth, template, dialog }: FlowScreen): HTMLElement {
        const label = this.u.element('span', name);
        label.append(this.u.element('small', dialog ? '창' : template));
        const entry = this.entry(id, [this.u.element('code', this.map.story.number(id)), label]);
        entry.style.paddingLeft = String(8 + Math.min(depth, 5) * 14) + 'px';
        return entry;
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
        this.detail.section(this.#panel, book, selected);
        return list.reduce((total, entry) => total + entry.items.length, 0);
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
            this.detail.held(this.#panel, p);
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
