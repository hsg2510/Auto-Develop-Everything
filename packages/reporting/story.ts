import type { FlowItem, FlowMove, FlowScreen } from './flow.js';
import type { ReportPictures, Used } from './pictures.js';
import type { ReportUi } from './ui.js';

interface CardText {
    readonly about: string;
    readonly open: () => void;
}

/** The map: from which screen, by which action, to which screen. Runs under file://. */
export class ReportStory {
    readonly #numbers = new Map<string, number>();
    readonly #screens = new Map<string, FlowScreen>();
    constructor(
        private readonly u: ReportUi,
        private readonly pictures: ReportPictures,
        readonly screens: readonly FlowScreen[]
    ) {
        for (const [index, screen] of screens.entries()) {
            this.#numbers.set(screen.id, index + 1);
            this.#screens.set(screen.id, screen);
        }
    }
    screen(id: string): FlowScreen | undefined {
        return this.#screens.get(id);
    }
    /** The way on which the map first arrives at the screen. */
    arrival({ id, parent }: FlowScreen): FlowMove | undefined {
        return this.#screens.get(parent ?? '')?.moves.find(({ to }) => to === id);
    }
    /** Why nothing leads to the screen. */
    start(screen: FlowScreen): string {
        return screen === this.screens[0] ? '시작 화면' : '들어온 길이 기록되지 않음';
    }
    number(id: string): string {
        return String(this.#numbers.get(id) ?? 0);
    }
    /** Changes inside the screen. Going back to how it was is no feature of its own. */
    changes(screen: FlowScreen): readonly FlowItem[] {
        return screen.items.filter(
            (item) =>
                item.outcome === 'change' &&
                item.tried &&
                !(item.later && item.result === screen.id)
        );
    }
    words(screen: FlowScreen): readonly string[] {
        const { name, detail, template, items } = screen;
        const controls = items.map(({ actionId }) => this.u.named(actionId));
        return [name, detail, template, ...controls];
    }
    render(target: HTMLElement, screens: readonly FlowScreen[]): void {
        const u = this.u;
        target.append(u.element('div', 'SCREEN MAP', 'kicker'), u.element('h2', '전체 흐름'));
        target.append(this.#intro());
        for (const screen of screens) {
            const row = this.#row(screen);
            if (row) target.append(row);
        }
    }
    #intro(): HTMLElement {
        const u = this.u;
        const box = u.element('div', '', 'legend');
        const total = (count: (screen: FlowScreen) => number) =>
            String(this.screens.reduce((sum, screen) => sum + count(screen), 0));
        const facts = [
            ['화면', String(this.screens.length)],
            ['화면 이동', total(({ moves }) => moves.length)],
            ['화면 안 변화', total((screen) => this.changes(screen).length)],
        ] as const;
        for (const [label, amount] of facts) {
            const fact = u.element('span', label + ' ');
            fact.append(u.element('b', amount));
            box.append(fact);
        }
        const guide =
            '카드 위쪽은 실제로 누른 곳이고, 화살표 아래는 그 결과로 나온 화면입니다. 화면을 누르면 그 화면의 모든 기능을 봅니다.';
        box.append(u.element('p', guide));
        return box;
    }
    #row(screen: FlowScreen): HTMLElement | undefined {
        const { u } = this;
        const changes = this.changes(screen);
        if (screen.moves.length + changes.length === 0) return;
        const row = u.element('section', '', 'flow');
        row.dataset['id'] = screen.id;
        const from = u.element('div', '', 'from');
        const place = screen.parent === null ? '시작 화면' : '출발 화면';
        from.append(u.element('small', place), this.card(screen, screen.id));
        const steps = u.element('div', '', 'to');
        if (screen.moves.length > 0) {
            const title = '다른 화면으로 이동 ' + String(screen.moves.length);
            steps.append(u.element('h4', title), ...this.#moves(screen));
        }
        if (changes.length > 0) {
            const title = '이 화면 안에서 바뀜 ' + String(changes.length);
            const cards = changes.map((item) => this.change(item));
            steps.append(u.element('h4', title), ...this.#grid(cards, 6));
        }
        row.append(from, steps);
        return row;
    }
    /** Ways to screens of one kind, such as the pages of several products, stand together. */
    #moves({ moves }: FlowScreen): readonly HTMLElement[] {
        const kinds = Map.groupBy(moves, ({ to }) => this.#screens.get(to)?.template ?? to);
        const single: HTMLElement[] = [];
        const more: HTMLElement[] = [];
        for (const group of kinds.values()) {
            const cards = group.map((move) => this.#move(move));
            const several = cards.length > 4;
            single.push(...(several ? cards.slice(0, 3) : cards));
            if (several) more.push(this.#fold(cards.slice(3), '같은 형식의 화면 '));
        }
        return [...this.#grid(single, 24), ...more];
    }
    #grid(cards: readonly HTMLElement[], limit: number): readonly HTMLElement[] {
        const grid = this.u.element('div', '', 'steps-grid');
        grid.append(...cards.slice(0, limit));
        return cards.length > limit ? [grid, this.#fold(cards.slice(limit), '나머지 ')] : [grid];
    }
    #fold(cards: readonly HTMLElement[], label: string): HTMLElement {
        const more = this.u.element('details');
        const grid = this.u.element('div', '', 'steps-grid');
        grid.append(...cards);
        const title = label + String(cards.length) + '개 더 보기';
        more.append(this.u.element('summary', title), grid);
        return more;
    }
    #move({ to, result, causes, first }: FlowMove): HTMLElement {
        const card = this.u.element('div', '', first ? 'step' : 'step known');
        const [cause, ...others] = causes;
        if (cause) card.append(this.cause(cause));
        const target = this.#screens.get(to);
        if (target) card.append(this.u.element('span', '↓', 'down'), this.card(target, result));
        if (others.length > 0) {
            const names = others.map(({ actionId }) => '‘' + this.u.named(actionId) + '’');
            card.append(this.u.element('p', '같은 곳으로 가는 곳: ' + names.join(', '), 'also'));
        }
        return card;
    }
    change(item: FlowItem): HTMLElement {
        const { u, pictures } = this;
        const card = u.element('div', '', 'step');
        card.append(this.cause(item), u.element('span', '↓', 'down'));
        const label = '‘' + u.named(item.actionId) + '’ 사용 뒤 화면';
        const after = item.result ?? item.stateId;
        card.append(pictures.after(item, after, label) ?? pictures.thumb(after, label));
        const effect = this.effect(item);
        if (effect !== '') card.append(u.element('p', effect, 'also'));
        return card;
    }
    /** Names what appeared, because a small difference is easy to miss in a picture. */
    effect({ actionId, stateId }: FlowItem): string {
        const step = this.u.data.transitions.find(
            (t) => t.actionId === actionId && t.from === stateId
        );
        const parts = (step?.effect ?? '').split(' · ');
        const nameless = new Set(['', 'link', 'button', 'generic', '[private]']);
        const label = this.u.named(actionId);
        const own = this.#bare(label);
        const opens =
            this.u.actions.get(actionId)?.role === 'disclosure' && !/접기$|−$/u.test(label);
        const names = parts
            .filter((part) => part.startsWith('+ '))
            .map((part) => this.u.legible(part.slice(2)).trim());
        // The control itself often turns into the one that closes the text again.
        const added = names.filter((name) => !nameless.has(name) && this.#bare(name) !== own);
        if (added.length === 0)
            return opens || names.some((name) => this.#bare(name) === own) ? '내용이 펼쳐짐' : '';
        const rest = added.length > 2 ? ' 외 ' + String(added.length - 2) + '개' : '';
        return '나타남: ' + added.slice(0, 2).join(', ') + rest;
    }
    /** A name without the part that changes when a text unfolds. */
    #bare(name: string): string {
        return name.replace(/\s*(?:[+−–▾▴→]|펼치기|펼쳐 보기|접기|열기|닫기)$/u, '').trim();
    }
    cause({ actionId, stateId }: Used): HTMLElement {
        const u = this.u;
        const box = u.element('div', '', 'cause');
        const name = u.named(actionId);
        const picture = this.pictures.control(stateId, actionId, '‘' + name + '’ 위치');
        if (picture) box.append(picture);
        const line = u.element('p');
        line.append(u.element('b', u.gesture(actionId)), ' ' + name);
        box.append(line);
        const place = u.place(actionId);
        if (place !== '') box.append(u.element('small', place));
        return box;
    }
    /** A screen as a button that opens everything known about it. */
    card(screen: FlowScreen, stateId: string, custom: Partial<CardText> = {}): HTMLElement {
        const u = this.u;
        const show = () => {
            u.navigate('flow', screen.id);
        };
        const { about = this.#amount(screen), open = show } = custom;
        const button = u.button('', open, 'screen');
        const title = u.element('strong', this.number(screen.id) + '. ' + screen.name);
        button.append(this.pictures.thumb(stateId, screen.name + ' 화면'), title);
        if (screen.detail !== '' && screen.detail !== screen.template)
            button.append(u.element('span', screen.detail));
        const kind = screen.dialog ? '창' : screen.template;
        button.append(u.element('small', kind + (about === '' ? '' : ' · ' + about)));
        return button;
    }
    #amount({ items }: FlowScreen): string {
        return '기능 ' + String(items.filter(({ common }) => !common).length);
    }
}
