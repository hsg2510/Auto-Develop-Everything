import type { ReportView } from '@ade/contracts';
import type { Control } from './controls.js';
import type { FlowScreen } from './flow.js';
import { cleanName, isPayment } from './wording.js';

/** Orders the pages of a service by the menu that the service itself offers. */
export class Places {
    readonly paths: readonly string[];
    readonly start: string;
    readonly #screens: ReadonlyMap<string, FlowScreen>;
    readonly #pages: ReadonlyMap<string, readonly FlowScreen[]>;
    readonly #menu = new Map<string, string>();
    readonly #goods: ReadonlySet<string>;
    readonly #closed: ReadonlySet<string>;
    readonly #roles: ReadonlyMap<string, string>;
    constructor(view: ReportView, screens: readonly FlowScreen[], controls: readonly Control[]) {
        this.#screens = new Map(screens.map((screen) => [screen.id, screen]));
        this.#pages = Map.groupBy(
            screens.filter(({ dialog }) => !dialog),
            ({ template }) => template
        );
        this.start = screens[0]?.template ?? '';
        this.#roles = new Map(view.states.map(({ id, role = '' }) => [id, role]));
        const shut = view.states.filter(({ observation }) =>
            ['forbidden', 'login-required', 'mfa-required'].includes(observation.access?.kind ?? '')
        );
        this.#closed = new Set(shut.map(({ id }) => id));
        const paid = controls.filter(({ name, common }) => !common && isPayment(name));
        this.#goods = new Set(paid.map(({ screen }) => screen.template));
        for (const { leads, common, action, screen, name } of controls) {
            const shared = common || /\bnav\b/u.test(action.context);
            if (leads === null || leads === this.start || name === '' || !shared) continue;
            if ((common || screen.template === this.start) && !this.#menu.has(leads))
                this.#menu.set(leads, name);
        }
        // The menu comes first. Pages that it does not name follow in the order of their discovery.
        const known = [...this.#pages.keys()].filter((path) => path !== this.start);
        const listed = [...this.#menu.keys()].filter((path) => this.#pages.has(path));
        this.paths = [...new Set([this.start, ...listed, ...known])];
    }
    /** The part of the service that the page belongs to, as the path of its first page. */
    area(path: string): string {
        let here = this.#pages.get(path)?.[0];
        while (here && !this.#menu.has(here.template)) {
            const before = this.#screens.get(here.parent ?? '');
            if (!before || before.template === this.start) return here.template;
            here = before;
        }
        return here?.template ?? path;
    }
    title(path: string): string {
        if (path === this.start) return '첫 화면';
        const [page] = this.pages(path);
        const name = page?.name ?? this.#menu.get(path) ?? path;
        const label = this.#menu.get(path);
        const several = this.choices(path).length > 1;
        const others = [...this.#pages].some(
            ([key, [other]]) => key !== path && other?.name === name
        );
        return label !== undefined && (several || others || name.length > 22) ? label : name;
    }
    /** What one of the pages of this kind shows, for names such as "buy the product". */
    noun(path: string): string {
        if (this.#goods.has(path) && (path.includes('/:') || this.choices(path).length > 1))
            return '상품';
        const parent = this.#screens.get(this.#pages.get(path)?.[0]?.parent ?? '');
        if (path.includes('/:') && parent && parent.template !== path)
            return this.noun(parent.template);
        return cleanName(this.title(path));
    }
    /** Where a function is found, in a few words. */
    where(path: string, screens: readonly FlowScreen[]): string {
        const noun = this.noun(path);
        if (noun === '상품') return '상품 화면';
        // Pages of one record are called by what they are, not by the record that was opened.
        if (/\/:[^/]+$/u.test(path)) return noun + ' 상세 화면';
        const names = [...new Set(screens.map((screen) => screen.name))];
        const [first = ''] = names;
        const inside = screens.some(({ template }) => template === this.start);
        const name = inside ? '첫 화면' : first + ' 화면';
        return names.length > 1 ? name + ' 외 ' + String(names.length - 1) + '개' : name;
    }
    /** Pages of one kind among which one is chosen, such as products. */
    choices(path: string): readonly FlowScreen[] {
        const pages = (this.#pages.get(path) ?? []).filter(({ id }) => !this.#closed.has(id));
        const groups = Map.groupBy(pages, ({ id }) => this.#roles.get(id) ?? '');
        const [most = []] = [...groups.values()].toSorted((a, b) => b.length - a.length);
        return new Set(most.map(({ name }) => name)).size > 1 ? most : [];
    }
    pages(path: string): readonly FlowScreen[] {
        return (this.#pages.get(path) ?? []).filter(({ id }) => !this.#closed.has(id));
    }
}
