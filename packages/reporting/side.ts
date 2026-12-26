import type { Branch } from './branches.js';
import type { Job } from './catalog.js';
import type { FlowScreen } from './flow.js';
import type { ReportOverview } from './overview.js';
import type { ReportPictures, Used } from './pictures.js';
import type { ReportStory } from './story.js';
import type { ReportUi } from './ui.js';

interface Ways {
    /** Shows another screen of the map. */
    readonly go: (screenId: string) => void;
    readonly close: () => void;
}

/** Everything about the screen that was chosen on the map. Runs under file://. */
export class ReportSide {
    readonly #branches = new Map<string, Branch>();
    // Functions at hand anywhere below the first screen of each tree.
    readonly #menus: ReadonlyMap<string, ReadonlySet<Job>>;
    constructor(
        private readonly u: ReportUi,
        private readonly pictures: ReportPictures,
        private readonly story: ReportStory,
        private readonly overview: ReportOverview,
        branches: readonly Branch[]
    ) {
        this.#collect(branches);
        const trees = Map.groupBy(story.screens, (screen) => this.#root(screen));
        this.#menus = new Map(
            [...trees].map(([root, screens]) => [root.id, this.#menu(root, screens)] as const)
        );
    }
    #collect(branches: readonly Branch[]): void {
        for (const branch of branches) {
            this.#branches.set(branch.screenId, branch);
            this.#collect(branch.children);
        }
    }
    render(screen: FlowScreen, ways: Ways): HTMLElement {
        const { u, pictures, story } = this;
        const { id, name, detail, template, dialog } = screen;
        const box = u.element('section', '', 'side');
        box.tabIndex = -1;
        box.setAttribute('aria-label', name);
        const close = u.button('×', ways.close, 'close');
        close.setAttribute('aria-label', '닫기');
        const facts = [detail === template ? '' : detail, dialog ? '창' : template];
        const about = facts.filter((fact) => fact !== '').join(' · ');
        const open = () => {
            u.navigate('flow', id);
        };
        const state = story.arrival(screen)?.result ?? id;
        box.append(
            close,
            u.element('h3', story.number(id) + '. ' + name),
            u.element('p', about, 'where'),
            pictures.thumb(state, name + ' 화면'),
            u.button('화면 자세히 보기', open, 'more-about'),
            this.#leaves(screen),
            ...this.#entry(screen, ways),
            ...this.#next(screen, ways)
        );
        return box;
    }
    #leaves(screen: FlowScreen): HTMLElement {
        const u = this.u;
        const box = u.element('div', '', 'leaves');
        const known = new Map(this.overview.jobs.map((job) => [job.id, job]));
        const { jobs = [], shared = [] } = this.#branches.get(screen.id) ?? {};
        const find = (ids: readonly string[]) => ids.flatMap((id) => known.get(id) ?? []);
        const [own, common] = [find(jobs), find(shared)];
        const groups = [
            ['이 화면에서 할 수 있는 일', own],
            ['모든 화면에서 쓰는 기능', common],
        ] as const;
        for (const [title, list] of groups) {
            if (list.length === 0) continue;
            const heading = u.element('h4', title + ' ');
            heading.append(u.element('small', String(list.length)));
            box.append(heading, ...list.map((job) => this.overview.row(job, '', screen.id)));
        }
        box.append(...this.#others(screen, [...own, ...common]));
        if (box.childElementCount === 0) box.append(...this.#contents(screen));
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
        const { u, overview, story } = this;
        const items = screen.items.filter(({ common, outcome }) => !common || outcome !== 'move');
        const opener = screen.dialog ? (story.arrival(screen)?.causes ?? []) : [];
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
    /** What was pressed on the screen before. */
    #entry(screen: FlowScreen, ways: Ways): readonly HTMLElement[] {
        const { u, story } = this;
        const title = u.element('h4', '들어온 길');
        const before = story.screen(screen.parent ?? '');
        if (!before) return [title, u.element('p', story.start(screen))];
        const line = u.element('p', '', 'pages');
        line.append(this.#link(before, ways));
        const [cause] = story.arrival(screen)?.causes ?? [];
        return [title, line, ...(cause ? [this.#pressed(cause)] : [])];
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
    /** All ways out, since the map draws only those that arrive somewhere for the first time. */
    #next({ moves }: FlowScreen, ways: Ways): readonly HTMLElement[] {
        const u = this.u;
        const targets = [...new Set(moves.map(({ to }) => to))];
        const screens = targets.flatMap((id) => this.story.screen(id) ?? []);
        if (screens.length === 0) return [];
        const title = u.element('h4', '여기서 가는 화면 ');
        title.append(u.element('small', String(screens.length)));
        const line = u.element('p', '', 'pages next');
        line.append(...screens.map((screen) => this.#link(screen, ways)));
        return [title, line];
    }
    #link({ id, name }: FlowScreen, { go }: Ways): HTMLElement {
        const open = () => {
            go(id);
        };
        return this.u.button(this.story.number(id) + '. ' + name, open, 'link');
    }
}
