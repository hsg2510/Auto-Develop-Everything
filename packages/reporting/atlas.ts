import type { Branch } from './branches.js';
import type { Job } from './catalog.js';
import type { FlowMove, FlowScreen } from './flow.js';
import type { ReportOverview } from './overview.js';
import type { ReportPictures, Used } from './pictures.js';
import type { ReportStory } from './story.js';
import type { ReportUi } from './ui.js';

/** What a search or a chosen status leaves of the map. */
export interface Choice {
    readonly jobs: ReadonlySet<Job>;
    readonly term: string;
    // Without a choice, screens that have no function are shown as well.
    readonly all: boolean;
}

/** The functions of the service on a tree of its screens. Runs under file://. */
export class ReportAtlas {
    readonly #jobs: ReadonlyMap<string, Job>;
    // Functions at hand anywhere below the first screen of each tree.
    readonly #menus: ReadonlyMap<string, ReadonlySet<Job>>;
    constructor(
        private readonly u: ReportUi,
        private readonly pictures: ReportPictures,
        private readonly story: ReportStory,
        private readonly overview: ReportOverview,
        private readonly branches: readonly Branch[]
    ) {
        this.#jobs = new Map(overview.jobs.map((job) => [job.id, job]));
        const trees = Map.groupBy(story.screens, (screen) => this.#root(screen));
        this.#menus = new Map(
            [...trees].map(([root, screens]) => [root.id, this.#menu(root, screens)] as const)
        );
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
    /** Returns how many screens are shown. */
    render(target: HTMLElement, choice: Choice): number {
        const tree = this.#tree(this.branches, choice);
        const count = tree.querySelectorAll('.node').length;
        if (count === 0) return 0;
        const guide =
            '화살표 왼쪽의 빨간 테두리는 그 화면으로 갈 때 누른 곳입니다. 화면 옆에는 거기서 할 수 있는 일이 있고, 아래로는 더 들어간 화면이 이어집니다.';
        target.append(this.u.element('p', guide, 'guide'), tree);
        return count;
    }
    #tree(branches: readonly Branch[], choice: Choice): HTMLElement {
        const list = this.u.element('ul', '', 'tree');
        const kind = ({ screenId }: Branch) => {
            const screen = this.story.screen(screenId);
            // Dialogs of one page, and pages that one address shows, have nothing in common.
            return !screen || screen.dialog || screen.entry ? screenId : screen.template;
        };
        for (const group of Map.groupBy(branches, (branch) => kind(branch)).values()) {
            const items = group.flatMap((branch) => this.#branch(branch, choice) ?? []);
            // Many screens of one kind, such as products, are alike. Some of them are enough.
            const several = items.length > 4;
            list.append(...(several ? items.slice(0, 3) : items));
            if (several) list.append(this.#more(items.slice(3)));
        }
        return list;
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
    /** Undefined when neither the screen nor anything below it was chosen. */
    #branch(branch: Branch, choice: Choice): HTMLElement | undefined {
        const screen = this.story.screen(branch.screenId);
        if (!screen) return;
        const below = this.#tree(branch.children, choice);
        const own = this.#chosen(branch.jobs, choice);
        const shared = this.#chosen(branch.shared, choice);
        const empty = own.length + shared.length + below.childElementCount === 0;
        if (empty && !choice.all && !this.#named(screen, choice)) return;
        const item = this.u.element('li');
        const node = this.u.element('div', '', 'node');
        node.dataset['id'] = screen.id;
        node.append(...this.#way(screen), this.#leaves(screen, { own, shared }, choice));
        item.append(node);
        if (below.childElementCount > 0) item.append(this.#under(below));
        return item;
    }
    #chosen(ids: readonly string[], { jobs }: Choice): readonly Job[] {
        return ids.flatMap((id) => this.#jobs.get(id) ?? []).filter((job) => jobs.has(job));
    }
    /** Whether the screen, or a button that leads to it, has the name that is searched. */
    #named(screen: FlowScreen, { term }: Choice): boolean {
        if (term === '') return false;
        const { name, detail, template } = screen;
        const causes = this.#arrival(screen)?.causes ?? [];
        const words = [name, detail, template, ...causes.map((c) => this.u.named(c.actionId))];
        return words.join(' ').toLowerCase().includes(term.toLowerCase());
    }
    #arrival({ id, parent }: FlowScreen): FlowMove | undefined {
        return this.story.screen(parent ?? '')?.moves.find(({ to }) => to === id);
    }
    /** What was pressed on the screen before, and the screen that opened. */
    #way(screen: FlowScreen): readonly HTMLElement[] {
        const { u, story } = this;
        const move = this.#arrival(screen);
        const start = screen === story.screens[0] ? '시작 화면' : '들어온 길이 기록되지 않음';
        const about = screen.parent === null ? start : '';
        const card = story.card(screen, move?.result ?? screen.id, about);
        const [cause] = move?.causes ?? [];
        if (!cause) return [card];
        return [this.#pressed(cause), u.element('span', '→', 'arrow'), card];
    }
    #pressed(cause: Used): HTMLElement {
        const { u, pictures, story } = this;
        const pressed = story.cause(cause);
        pressed.classList.add('pressed');
        const { stateId, actionId } = cause;
        if (pictures.spot(stateId, actionId)) return pressed;
        // Some controls, such as those of a slide that is not in view, have no place to point at.
        pressed.prepend(pictures.thumb(stateId, '‘' + u.named(actionId) + '’ 누른 화면'));
        if (pictures.known(stateId))
            pressed.append(u.element('small', '캡처에 누른 위치가 보이지 않음'));
        return pressed;
    }
    #leaves(
        screen: FlowScreen,
        { own, shared }: { readonly own: readonly Job[]; readonly shared: readonly Job[] },
        { term, all }: Choice
    ): HTMLElement {
        const u = this.u;
        const box = u.element('div', '', 'leaves');
        const groups = [
            ['이 화면에서 할 수 있는 일', own],
            ['모든 화면에서 쓰는 기능', shared],
        ] as const;
        for (const [title, jobs] of groups) {
            if (jobs.length === 0) continue;
            const heading = u.element('h4', title + ' ');
            heading.append(u.element('small', String(jobs.length)));
            const rows = jobs.map((job) => this.overview.row(job, term, screen.id));
            const list = u.element('div', '', 'leaf-grid');
            u.folded(list, rows, all && rows.length > 10 ? 8 : rows.length, '개 더 보기');
            box.append(heading, list);
        }
        if (all) box.append(...this.#others(screen, [...own, ...shared]));
        if (all && box.childElementCount === 0) box.append(...this.#contents(screen));
        return box;
    }
    #root(screen: FlowScreen): FlowScreen {
        const parent = this.story.screen(screen.parent ?? '');
        return parent ? this.#root(parent) : screen;
    }
    /** Functions of the first screen of a tree that more than half of its pages have too. */
    #menu(root: FlowScreen, screens: readonly FlowScreen[]): ReadonlySet<Job> {
        const pages = screens.filter(({ dialog }) => !dialog);
        const jobsOf = ({ items }: FlowScreen) =>
            new Set(items.flatMap(({ actionId }) => this.overview.serving(actionId) ?? []));
        const lists = pages.map((page) => jobsOf(page));
        const often = [...jobsOf(root)].filter(
            (job) => lists.filter((jobs) => jobs.has(job)).length * 2 > pages.length
        );
        return new Set(often);
    }
    /** Functions that this screen has as well, but that the map lists on another one. */
    #others(screen: FlowScreen, listed: readonly Job[]): readonly HTMLElement[] {
        const { u, overview } = this;
        const items = screen.items.filter(({ common, outcome }) => !common || outcome !== 'move');
        const opener = screen.dialog ? (this.#arrival(screen)?.causes ?? []) : [];
        const serving = [...opener, ...items].map((item) => overview.serving(item.actionId));
        const menu = this.#menus.get(this.#root(screen).id);
        const jobs = [...new Set(serving)].filter(
            (job) => job !== undefined && !listed.includes(job) && menu?.has(job) !== true
        );
        if (jobs.length === 0) return [];
        const line = u.element('p', '', 'pages');
        for (const job of jobs) if (job) line.append(u.refer('jobs', job.id, job.name));
        const title = screen.dialog ? '이 창을 여는 기능' : '다른 화면과 같은 기능';
        return [u.element('h4', title), line];
    }
    /** The headings of a screen that has no function, since they are what it is there for. */
    #contents({ id, name }: FlowScreen): readonly HTMLElement[] {
        const { u } = this;
        const headings = u.states.get(id)?.observation.headings ?? [];
        const known = new Set([name, this.overview.catalog.service]);
        const told = [...new Set(headings)].filter((heading) => !known.has(heading)).slice(0, 4);
        const title = u.element('h4', '읽는 화면');
        return [title, ...told.map((heading) => u.element('p', heading, 'reading'))];
    }
    #under(below: HTMLElement): HTMLElement {
        const fold = this.u.element('details', '', 'under');
        fold.open = true;
        fold.append(this.u.element('summary', '여기서 들어가는 화면'), below);
        return fold;
    }
}
