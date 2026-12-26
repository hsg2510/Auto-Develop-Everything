import type { Branch } from './branches.js';
import type { ReportCanvas } from './canvas.js';
import type { Job } from './catalog.js';
import type { FlowScreen } from './flow.js';
import type { ReportOverview } from './overview.js';
import type { ReportSide } from './side.js';
import type { ReportStory } from './story.js';
import type { ReportUi } from './ui.js';

/** What a search or a chosen status leaves of the map. */
export interface Choice {
    readonly jobs: ReadonlySet<Job>;
    readonly term: string;
    // Without a choice, screens that have no function are shown as well.
    readonly all: boolean;
}
interface Drawing extends Choice {
    readonly pick: (screenId: string) => void;
}
interface Parts {
    readonly side: ReportSide;
    readonly canvas: ReportCanvas;
}

/** The screens from left to right, joined by what was pressed. Runs under file://. */
export class ReportAtlas {
    readonly #jobs: ReadonlyMap<string, Job>;
    constructor(
        private readonly u: ReportUi,
        private readonly story: ReportStory,
        private readonly overview: ReportOverview,
        private readonly parts: Parts,
        private readonly branches: readonly Branch[]
    ) {
        this.#jobs = new Map(overview.jobs.map((job) => [job.id, job]));
        document.addEventListener('keydown', ({ key }) => {
            const chart = document.querySelector<HTMLElement>('.chart:has(>.side)');
            if (key === 'Escape' && chart) this.#close(chart);
        });
    }
    /** The screen on which the map shows the function. */
    home(job: Job, branches = this.branches): string | undefined {
        for (const { screenId, jobs, shared, children } of branches) {
            if (jobs.includes(job.id) || shared.includes(job.id)) return screenId;
            const below = this.home(job, children);
            if (below !== undefined) return below;
        }
        return undefined;
    }
    /** Returns how many screens are shown. The chosen one is opened beside the map. */
    render(target: HTMLElement, choice: Choice, chosen = ''): number {
        const { u, parts } = this;
        const chart = u.element('div', '', 'chart');
        const pick = (id: string) => {
            this.#pick(chart, id);
        };
        const tree = this.#tree(this.branches, { ...choice, pick });
        const count = tree.querySelectorAll('.node').length;
        if (count === 0) return 0;
        const { frame, tools, start } = parts.canvas.mount(tree, '화면 흐름도');
        const guide =
            '왼쪽에서 오른쪽으로 이어집니다. 화살표 위의 캡처는 누른 곳이고, 화면을 누르면 자세한 내용이 열립니다.';
        const bar = u.element('div', '', 'chart-bar');
        bar.append(u.element('p', guide, 'guide'), tools);
        chart.append(frame);
        target.append(bar, chart);
        start();
        if (this.#node(chart, chosen)) pick(chosen);
        return count;
    }
    #node(chart: HTMLElement, id: string): HTMLElement | undefined {
        const nodes = chart.querySelectorAll<HTMLElement>('.node');
        return [...nodes].find((node) => node.dataset['id'] === id);
    }
    #pick(chart: HTMLElement, id: string): void {
        const screen = this.story.screen(id);
        const node = this.#node(chart, id);
        // A search may have left it out. Its own address shows the map with all screens.
        if (!node || !screen) {
            this.u.navigate('map', id);
            return;
        }
        this.#clear(chart);
        node.classList.add('chosen');
        for (let item = node.closest('li'); item; ) {
            item.classList.add('on');
            const fold = item.closest('details');
            if (fold) fold.open = true;
            item = item.parentElement?.closest('li') ?? null;
        }
        const side = this.parts.side.render(screen, {
            go: (to) => {
                this.#pick(chart, to);
            },
            close: () => {
                this.#close(chart);
            },
        });
        chart.append(side);
        side.focus({ preventScroll: true });
        node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    #clear(chart: HTMLElement): void {
        chart.querySelector('.side')?.remove();
        for (const item of chart.querySelectorAll('.on')) item.classList.remove('on');
        chart.querySelector('.chosen')?.classList.remove('chosen');
    }
    #close(chart: HTMLElement): void {
        const button = chart.querySelector<HTMLElement>('.chosen .screen');
        this.#clear(chart);
        button?.focus({ preventScroll: true });
    }
    #tree(branches: readonly Branch[], drawing: Drawing): HTMLElement {
        const list = this.u.element('ul', '', 'tree');
        const kind = ({ screenId }: Branch) => {
            const screen = this.story.screen(screenId);
            // Dialogs of one page, and pages that one address shows, have nothing in common.
            return !screen || screen.dialog || screen.entry ? screenId : screen.template;
        };
        for (const group of Map.groupBy(branches, (branch) => kind(branch)).values()) {
            const items = group.flatMap((branch) => this.#branch(branch, drawing) ?? []);
            // Many screens of one kind, such as products, are alike. Some of them are enough.
            const several = items.length > 4;
            list.append(...(several ? items.slice(0, 3) : items));
            if (several) list.append(this.#more(items.slice(3)));
        }
        return list;
    }
    /** Many screens after one would make the map far higher than wide. Then they take several lanes. */
    #lanes(list: HTMLElement): HTMLElement {
        const items = [...list.children];
        if (items.length <= 6) return list;
        const size = Math.max(6, Math.ceil(items.length / 4));
        const lanes = this.u.element('ul', '', 'tree lanes');
        for (let start = 0; start < items.length; start += size) {
            const lane = this.u.element('li', '', 'lane');
            const part = this.u.element('ul', '', 'tree');
            part.append(...items.slice(start, start + size));
            lane.append(part);
            lanes.append(lane);
        }
        return lanes;
    }
    #more(items: readonly HTMLElement[]): HTMLElement {
        const u = this.u;
        const item = u.element('li', '', 'more');
        const fold = u.element('details');
        const list = u.element('ul', '', 'tree');
        list.append(...items);
        const label = '같은 형식의 화면 ' + String(items.length) + '개 더 보기';
        fold.append(u.element('summary', label), list);
        item.append(fold);
        return item;
    }
    /** Undefined when neither the screen nor anything after it was chosen. */
    #branch(branch: Branch, drawing: Drawing): HTMLElement | undefined {
        const screen = this.story.screen(branch.screenId);
        if (!screen) return;
        const after = this.#lanes(this.#tree(branch.children, drawing));
        const own = this.#chosen(branch.jobs, drawing);
        const shared = this.#chosen(branch.shared, drawing);
        const empty = own.length + shared.length + after.childElementCount === 0;
        if (empty && !drawing.all && !this.#named(screen, drawing)) return;
        const item = this.u.element('li');
        const hop = this.u.element('div', '', 'hop');
        hop.append(...this.#edge(screen), this.#card(screen, { own, shared }, drawing));
        item.append(hop);
        if (after.childElementCount > 0) item.append(this.#under(screen, after));
        return item;
    }
    #chosen(ids: readonly string[], { jobs }: Choice): readonly Job[] {
        return ids.flatMap((id) => this.#jobs.get(id) ?? []).filter((job) => jobs.has(job));
    }
    /** Whether the screen, or a button that leads to it, has the name that is searched. */
    #named(screen: FlowScreen, { term }: Choice): boolean {
        if (term === '') return false;
        const { name, detail, template } = screen;
        const causes = this.story.arrival(screen)?.causes ?? [];
        const words = [name, detail, template, ...causes.map((c) => this.u.named(c.actionId))];
        return words.join(' ').toLowerCase().includes(term.toLowerCase());
    }
    /** The arrow to the screen, with what was pressed on the one before. */
    #edge(screen: FlowScreen): readonly HTMLElement[] {
        if (screen.parent === null) return [];
        const edge = this.u.element('div', '', 'edge');
        const [cause] = this.story.arrival(screen)?.causes ?? [];
        if (cause) {
            const pressed = this.story.cause(cause);
            pressed.classList.add('pressed');
            edge.append(pressed);
        }
        return [edge];
    }
    #card(
        screen: FlowScreen,
        { own, shared }: { readonly own: readonly Job[]; readonly shared: readonly Job[] },
        { term, all, pick }: Drawing
    ): HTMLElement {
        const { u, story } = this;
        const { id, dialog, parent } = screen;
        const open = () => {
            pick(id);
        };
        const node = u.element('div', '', dialog ? 'node dialog' : 'node');
        node.dataset['id'] = id;
        const about = parent === null ? story.start(screen) : '';
        node.append(story.card(screen, story.arrival(screen)?.result ?? id, { about, open }));
        const jobs = [...own, ...shared];
        const shown = all && jobs.length > 5 ? jobs.slice(0, 4) : jobs;
        node.append(...shown.map((job) => this.#task(job, term)));
        const rest = jobs.length - shown.length;
        if (rest > 0) node.append(u.button('나머지 ' + String(rest) + '개 보기', open, 'rest'));
        return node;
    }
    #task(job: Job, term: string): HTMLElement {
        const { u, overview } = this;
        const open = () => {
            u.navigate('jobs', job.id);
        };
        const task = u.button('', open, 'task');
        task.title = job.name;
        task.append(u.element('strong', job.name), overview.chip(job));
        const found = overview.found(job, term);
        if (found !== undefined) task.append(u.element('small', '찾은 말: ' + found));
        return task;
    }
    #under({ name }: FlowScreen, after: HTMLElement): HTMLElement {
        const u = this.u;
        const fold = u.element('details', '', 'under');
        fold.open = true;
        const count = String(after.querySelectorAll('.node').length);
        const summary = u.element('summary');
        summary.setAttribute('aria-label', '‘' + name + '’에서 들어가는 화면 ' + count + '개');
        summary.append(u.element('span', count));
        fold.append(summary, after);
        return fold;
    }
}
