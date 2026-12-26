import type { Catalog, Job, JobArea, JobControl, JobStatus } from './catalog.js';
import type { ReportPictures } from './pictures.js';
import type { ReportStory } from './story.js';
import type { ReportUi } from './ui.js';

/** What a person can do in the service, on one page. Runs under file://. */
export class ReportOverview {
    readonly labels: Readonly<Record<JobStatus, string>> = {
        seen: '확인함',
        held: '누르지 않음',
        out: '바깥 서비스',
        same: '변화 없음',
        idle: '아직 안 해 봄',
    };
    readonly jobs: readonly Job[];
    readonly #areas = new Map<string, JobArea>();
    readonly #serving = new Map<string, Job>();
    constructor(
        private readonly u: ReportUi,
        private readonly pictures: ReportPictures,
        private readonly story: ReportStory,
        readonly catalog: Catalog
    ) {
        this.jobs = catalog.areas.flatMap(({ jobs }) => jobs);
        for (const area of catalog.areas)
            for (const job of area.jobs) this.#areas.set(job.id, area);
        for (const job of this.jobs)
            for (const { item } of job.controls) this.#serving.set(item.actionId, job);
    }
    /** The function that a control belongs to. */
    serving(actionId: string): Job | undefined {
        return this.#serving.get(actionId);
    }
    area(job: Job): string {
        return this.#areas.get(job.id)?.name ?? '';
    }
    /** The first page has a title like all others, but everybody knows it as the first one. */
    place(screenId: string): string {
        const [start] = this.story.screens;
        const screen = this.story.screen(screenId);
        const first = screen?.template === start?.template && screen?.dialog === false;
        return first ? '첫 화면' : (screen?.name ?? '');
    }
    /** The words by which a function can be found, with the original ones of its controls. */
    words(job: Job): readonly string[] {
        const ways = this.ways(job);
        const controls = [...job.controls, ...ways].map(({ name }) => name);
        const places = job.controls.map(({ screenId }) => this.place(screenId));
        const choices = job.choices.map((id) => this.place(id));
        return [...new Set([job.name, this.area(job), ...controls, ...places, ...choices])];
    }
    ways({ path }: Job): readonly JobControl[] {
        const found = Object.entries(this.catalog.ways).find(([key]) => key === path);
        return found?.[1] ?? [];
    }
    render(target: HTMLElement, jobs: ReadonlySet<Job>, term: string): void {
        const u = this.u;
        const page = u.element('div', '', 'areas');
        for (const area of this.catalog.areas) {
            const shown = area.jobs.filter((job) => jobs.has(job));
            if (shown.length > 0) page.append(this.#area(area, shown, term));
        }
        if (jobs.size === this.jobs.length) page.append(...this.#others());
        target.append(page);
    }
    #area({ id, name, pages, jobs }: JobArea, shown: readonly Job[], term: string): HTMLElement {
        const u = this.u;
        const box = this.#box(name, String(shown.length));
        box.dataset['id'] = id;
        const rows = shown.map((job) => this.row(job, term));
        u.folded(box, rows, term === '' && rows.length > 10 ? 8 : rows.length, '개 더 보기');
        if (pages.length > 0 && shown.length === jobs.length) {
            const line = u.element('p', '읽는 화면 ', 'pages');
            line.append(...pages.map((page) => this.#page(page)));
            box.append(line);
        }
        return box;
    }
    #box(title: string, count: string): HTMLElement {
        const box = this.u.element('section', '', 'area');
        const heading = this.u.element('h3', title);
        heading.append(this.u.element('small', count));
        box.append(heading);
        return box;
    }
    #page(id: string): HTMLElement {
        return this.u.refer('flow', id, this.place(id));
    }
    /** One function as a button. `screenId` limits its picture to that screen. */
    row(job: Job, term: string, screenId?: string): HTMLElement {
        const u = this.u;
        const open = () => {
            u.navigate('jobs', job.id);
        };
        const row = u.button('', open, 'job');
        const text = u.element('span');
        text.append(u.element('strong', job.name), u.element('small', this.#about(job, term)));
        const picture = this.#picture(this.#at(job, screenId));
        if (picture) row.append(picture);
        row.append(text, this.chip(job));
        return row;
    }
    /** The function with its controls as they are on one screen, not where they were used. */
    #at(job: Job, screenId = ''): Job {
        const items = new Map(
            this.story.screen(screenId)?.items.map((item) => [item.actionId, item])
        );
        const controls = job.controls
            .filter((control) => control.screenId === screenId)
            .map((control) => ({
                ...control,
                item: items.get(control.item.actionId) ?? control.item,
            }));
        return controls.length > 0 ? { ...job, controls } : job;
    }
    chip({ status }: Job): HTMLElement {
        return this.u.element('em', this.labels[status], 'chip ' + status);
    }
    /** The words on the page itself. They help where the name of a function is not enough. */
    #about(job: Job, term: string): string {
        const found = this.found(job, term);
        if (found !== undefined) return '찾은 말: ' + found;
        if (job.kind === 'out') return job.where + ' → ' + (job.note ?? '');
        const named = job.controls.filter(({ part }) => part !== 'press' && part !== 'inside');
        const names = [...new Set(named.map(({ name }) => name))].filter(
            (name) => name !== '' && !/^\d+$/u.test(name)
        );
        const all = job.kind === 'list' ? job.choices.map((id) => this.place(id)) : names;
        if (all.length < 2 && job.kind !== 'form') return job.where;
        const rest = all.length > 3 ? ' 외 ' + String(all.length - 3) : '';
        return all.slice(0, 3).join(' · ') + rest;
    }
    /** Why a search found the function, unless its own name tells. */
    found(job: Job, term: string): string | undefined {
        if (term === '' || this.#has(job.name, term)) return;
        return this.words(job).find((word) => this.#has(word, term));
    }
    #has(word: string, term: string): boolean {
        return word.toLowerCase().includes(term.toLowerCase());
    }
    /** The control that shows best what the function does. */
    main({ controls }: Job): JobControl | undefined {
        const value = ({ item, part }: JobControl) => {
            const { outcome, tried, stateId, actionId } = item;
            const did = outcome === 'change' || outcome === 'move';
            const spot = this.pictures.spot(stateId, actionId) !== undefined;
            return Number(part !== 'inside') * 8 + Number(spot) * 4 + Number(did && tried) * 2;
        };
        return controls.toSorted((a, b) => value(b) - value(a))[0];
    }
    #picture(job: Job): HTMLElement | undefined {
        const { pictures } = this;
        const [choice] = job.choices;
        const main = this.main(job);
        const stateId = choice ?? main?.item.stateId ?? '';
        if (!pictures.known(stateId)) return;
        const label = job.name + ' 위치';
        const part = choice === undefined && main ? this.#part(job, main, label) : undefined;
        return part ?? pictures.thumb(stateId, label);
    }
    /** The form, or the button in question so close that its words can be read. */
    #part(job: Job, { item }: JobControl, label: string): HTMLElement | undefined {
        const { pictures } = this;
        const { stateId, actionId } = item;
        const single = job.kind === 'act' || job.kind === 'out';
        const fields = job.controls.filter((control) => control.item.stateId === stateId);
        const ids = job.kind === 'form' ? fields.map((control) => control.item.actionId) : [];
        const region =
            pictures.over(stateId, ids, 0.5625, 300) ??
            pictures.around(stateId, actionId, 0.5625, single ? 180 : 240);
        const box = region && pictures.detail(stateId, region, label);
        const spot = pictures.spot(stateId, actionId);
        if (box && spot && single) box.append(pictures.ring(spot, region));
        return box;
    }
    /** Everything that is no function, so that nothing found is left out. */
    #others(): readonly HTMLElement[] {
        const { u, catalog } = this;
        const pages = catalog.readings.map((id) => this.#page(id));
        const links = catalog.links.map(({ name, host }) => {
            const link = u.element('span', name + ' ');
            link.append(u.element('small', host));
            return link;
        });
        const names = [...new Set(catalog.unopened.map(({ name }) => name))];
        const unopened = names.map((name) => u.element('span', name));
        const groups = [
            ['읽는 화면', pages],
            ['바깥 서비스로 가는 링크', links],
            ['아직 열지 않은 화면', unopened],
        ] as const;
        return groups.flatMap(([title, items]) => {
            if (items.length === 0) return [];
            const box = this.#box(title, String(items.length));
            const line = u.element('p', '', 'pages');
            line.append(...items);
            box.append(line);
            return [box];
        });
    }
}
