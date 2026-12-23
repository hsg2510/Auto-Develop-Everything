import type { FlowItem, FlowScreen } from './flow.js';
import type { ReportOverview } from './overview.js';
import type { ReportPictures } from './pictures.js';
import type { ReportStory } from './story.js';
import type { ReportUi } from './ui.js';

type Group = 'move' | 'change' | 'input' | 'out' | 'rest' | 'shared';

/** One screen: its capture with numbered controls, and what each of them does. */
export class ReportScreen {
    constructor(
        private readonly u: ReportUi,
        private readonly pictures: ReportPictures,
        private readonly story: ReportStory,
        private readonly overview: ReportOverview
    ) {}
    render(target: HTMLElement, screen: FlowScreen): void {
        const u = this.u;
        const open = () => {
            u.navigate('flow', '');
        };
        const back = u.button('← 전체 흐름', open, 'back');
        const kind = screen.dialog ? '창 ' : '화면 ';
        const title = u.element('h2', screen.name);
        target.append(back, u.element('div', kind + this.story.number(screen.id), 'kicker'), title);
        if (screen.detail !== '') target.append(u.element('p', screen.detail));
        target.append(u.element('code', u.states.get(screen.id)?.observation.url ?? ''));
        this.#route(target, screen);
        const numbers = this.#numbers(screen);
        const columns = u.element('div', '', 'sheet');
        columns.append(this.#capture(screen, numbers), this.#lists(screen, numbers));
        target.append(columns);
        this.#record(target, screen);
    }
    /** The screens and actions on the way from the start to this screen. */
    #route(target: HTMLElement, screen: FlowScreen): void {
        const u = this.u;
        const steps: HTMLElement[] = [];
        let here = screen;
        while (here.parent !== null) {
            const before = this.story.screen(here.parent);
            const move = before?.moves.find(({ to }) => to === here.id);
            const cause = move?.causes[0];
            if (!before || !cause) break;
            const step = u.element('li');
            const action = '‘' + u.named(cause.actionId) + '’ ' + u.gesture(cause.actionId);
            step.append(this.#name(before), u.element('span', action + ' →'));
            steps.unshift(step);
            here = before;
        }
        if (steps.length === 0) return;
        const list = u.element('ol', '', 'way');
        list.append(...steps, u.element('li', screen.name));
        target.append(list);
    }
    #name(screen: FlowScreen): HTMLElement {
        return this.u.refer('flow', screen.id, screen.name);
    }
    /** The shared menu is described where it is met first. Every other screen would repeat it. */
    #numbers({ items, parent }: FlowScreen): ReadonlyMap<FlowItem, number> {
        const own = items.filter(({ common }) => !common || parent === null);
        return new Map(own.map((item, index) => [item, index + 1]));
    }
    #group(item: FlowItem, number: number | undefined): Group {
        if (number === undefined) return 'shared';
        if (item.kind === 'fill' || item.kind === 'select') return 'input';
        const { outcome } = item;
        return outcome === 'same' || outcome === 'held' || outcome === 'idle' ? 'rest' : outcome;
    }
    #capture(screen: FlowScreen, numbers: ReadonlyMap<FlowItem, number>): HTMLElement {
        const { u, pictures } = this;
        const side = u.element('div', '', 'capture');
        const picture = pictures.picture(screen.id);
        if (!picture) {
            side.append(pictures.thumb(screen.id, screen.name + ' 화면'));
            return side;
        }
        const { width, height, spots, view, whole } = picture;
        const all = { x: 0, y: 0, width, height };
        const sheet = pictures.detail(screen.id, all, screen.name + ' 전체 화면');
        if (!sheet) return side;
        // An area as large as the window is the page itself. A frame around it would say nothing.
        const places = spots.filter((spot) => spot.width * 2 < width || spot.height < view.height);
        for (const spot of places.toSorted((a, b) => b.width * b.height - a.width * a.height)) {
            const found = [...numbers].find(([item]) => item.actionId === spot.actionId);
            if (!found || found[0].later) continue;
            const pin = this.#pin(...found);
            pictures.place(pin, spot, all);
            sheet.append(pin);
        }
        side.append(sheet);
        if (!whole)
            side.append(u.element('p', '화면이 길어 아래쪽은 캡처하지 않았습니다.', 'also'));
        return side;
    }
    #pin(item: FlowItem, number: number): HTMLElement {
        const pin = this.u.button(String(number), () => {
            this.#point(pin.closest('.sheet'), number, 'item');
        });
        pin.className = 'pin ' + this.#group(item, number);
        pin.dataset['number'] = String(number);
        pin.title = String(number) + '. ' + this.u.named(item.actionId);
        pin.setAttribute('aria-label', pin.title);
        return pin;
    }
    /** Leads from a control in the capture to its description and back. */
    #point(columns: ParentNode | null, number: number, kind: 'pin' | 'item'): void {
        for (const old of columns?.querySelectorAll('.chosen') ?? [])
            old.classList.remove('chosen');
        const same = '[data-number="' + String(number) + '"]';
        for (const found of columns?.querySelectorAll<HTMLElement>(same) ?? []) {
            found.classList.add('chosen');
            if (found.classList.contains(kind)) found.scrollIntoView({ block: 'center' });
        }
    }
    #lists(screen: FlowScreen, numbers: ReadonlyMap<FlowItem, number>): HTMLElement {
        const u = this.u;
        const side = u.element('div', '', 'lists');
        const groups = Map.groupBy(screen.items, (item) => this.#group(item, numbers.get(item)));
        const titles = {
            move: '다른 화면으로 이동',
            change: '화면 안에서 바뀜',
            input: '입력과 선택',
            out: '다른 사이트로 나가는 링크',
            rest: '그 밖의 기능',
            shared: '모든 화면에 있는 공통 메뉴',
        } as const;
        for (const [key, title] of Object.entries(titles)) {
            const items = [...groups].find(([name]) => name === key)?.[1] ?? [];
            if (items.length === 0) continue;
            const box = u.element('details', '', 'kind ' + key);
            box.open = key !== 'shared';
            box.append(u.element('summary', title + ' ' + String(items.length)));
            for (const item of items) box.append(this.#item(item, numbers.get(item)));
            side.append(box);
        }
        if (side.childElementCount === 0)
            side.append(u.element('p', '이 화면에서 찾은 기능이 없습니다.', 'empty'));
        return side;
    }
    #item(item: FlowItem, number: number | undefined): HTMLElement {
        const { u } = this;
        const row = u.element('div', '', 'item');
        if (number !== undefined) {
            row.dataset['number'] = String(number);
            const mark = u.button(String(number), () => {
                this.#point(row.closest('.sheet'), number, 'pin');
            });
            mark.className = 'mark';
            mark.setAttribute('aria-label', '화면에서 ' + String(number) + '번 위치 보기');
            row.append(mark);
        }
        const text = u.element('div');
        const line = u.element('p', '', 'name');
        line.append(this.#title(item), u.element('small', u.gesture(item.actionId)));
        text.append(line, u.element('p', this.#result(item)));
        const place = u.place(item.actionId);
        if (place !== '') line.append(u.element('small', ' · ' + place));
        row.append(text);
        const picture = this.#picture(item);
        if (picture) row.append(picture);
        return row;
    }
    /** Leads to the function that the control serves, or else to what was recorded about it. */
    #title({ actionId, featureId }: FlowItem): HTMLElement {
        const { u, overview } = this;
        const job = overview.serving(actionId);
        if (job) return u.refer('jobs', job.id, u.named(actionId));
        if (featureId !== null) return u.refer('tree', featureId, u.named(actionId));
        return u.element('b', u.named(actionId));
    }
    #picture(item: FlowItem): HTMLElement | undefined {
        const { u, pictures, story } = this;
        const { outcome, to, result, stateId, actionId } = item;
        if (outcome === 'move' && to !== null) {
            const target = story.screen(to);
            if (!target) return;
            const open = () => {
                u.navigate('flow', to);
            };
            const button = u.button('', open, 'mini');
            button.setAttribute('aria-label', target.name + ' 화면 열기');
            button.append(pictures.thumb(result ?? to, target.name + ' 화면'));
            return button;
        }
        const region = pictures.around(stateId, actionId, 0.5, 420);
        if (!region) return;
        const label = '‘' + u.named(actionId) + '’';
        const after = outcome === 'change' && result !== null ? result : null;
        // Only what the numbered capture does not already show needs a picture of its own.
        if (after === null && !item.later) return;
        const picture = pictures.detail(after ?? stateId, region, label);
        picture?.classList.add('mini');
        return picture;
    }
    #result(item: FlowItem): string {
        return (item.later ? '다른 조작 뒤에 나타남 · ' : '') + this.#described(item);
    }
    #described(item: FlowItem): string {
        const { outcome, to, note, tried } = item;
        const about = note ?? '';
        switch (outcome) {
            case 'move': {
                const target = to ?? '';
                const basis = tried ? '' : ' (이 화면에서는 누르지 않음)';
                const name = this.story.screen(target)?.name ?? '';
                return '→ ' + this.story.number(target) + '. ' + name + basis;
            }
            case 'change': {
                return this.story.effect(item) || '이 화면의 내용이 바뀜';
            }
            case 'same': {
                return '실행했지만 눈에 띄는 변화 없음';
            }
            case 'out': {
                const where = about === '' ? '전화나 메일 같은 링크' : '외부 사이트 ' + about;
                return where + ' · 열지 않음';
            }
            case 'held': {
                return '실행하지 않음 · ' + this.u.words.reason(about);
            }
            case 'idle': {
                return '아직 실행하지 않음';
            }
        }
    }
    #record(target: HTMLElement, screen: FlowScreen): void {
        const u = this.u;
        const more = u.element('details');
        const count = String(screen.stateIds.length);
        more.append(u.element('summary', '이 화면에서 관찰한 상태 ' + count + '개와 근거'));
        for (const id of screen.stateIds) more.append(u.link('states', id));
        target.append(more);
    }
}
