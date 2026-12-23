import type { ActionSpec } from '@ade/contracts';
import type { Control } from './controls.js';
import type { FlowScreen } from './flow.js';
import {
    cleanName,
    deed,
    isChoice,
    isDeed,
    isPager,
    isUndo,
    placeOf,
    together,
    withObject,
} from './wording.js';

export type JobKind = 'list' | 'pick' | 'look' | 'form' | 'act' | 'out';
interface Part {
    readonly control: Control;
    readonly part: 'field' | 'press' | 'inside' | null;
}
export interface Draft {
    readonly path: string;
    readonly kind: JobKind;
    readonly name: string;
    readonly controls: readonly Part[];
    readonly choices?: readonly FlowScreen[];
}
export interface Page {
    readonly path: string;
    readonly noun: string;
    readonly title: string;
}
/** Controls behind each dialog. They belong to the control that opens it, which takes them out. */
export type Dialogs = Map<string, readonly Control[]>;

const chosen: ReadonlySet<string> = new Set(['checkbox', 'radio', 'switch', 'tab', 'combobox']);
function formOf({ context }: ActionSpec): string | null {
    const parts = context.split(' / ');
    const index = parts.findLastIndex((part) => /^form(?: |$)/iu.test(part));
    return index === -1 ? null : parts.slice(0, index + 1).join(' / ');
}
const isField = ({ action: { kind, role } }: Control): boolean =>
    kind === 'fill' || kind === 'select' || chosen.has(role);
const isPress = ({ action, name }: Control): boolean =>
    !isUndo(name) && (action.submit === true || isDeed(name));
const unfolds = ({ action: { role, expanded }, name }: Control): boolean =>
    role === 'disclosure' || expanded !== undefined || name.endsWith('펼치기');
const isWork = (control: Control): boolean => isField(control) || isPress(control);
const plain = (control: Control): Part => ({ control, part: null });

class PageJobs {
    readonly skipped: Control[] = [];
    readonly #left: Set<Control>;
    readonly #drafts: Draft[] = [];
    constructor(
        controls: readonly Control[],
        private readonly dialogs: Dialogs,
        private readonly page: Page
    ) {
        this.#left = new Set(controls);
    }
    build(): readonly Draft[] {
        this.#outside();
        this.#forms();
        this.#choices();
        this.#deeds();
        this.#looks();
        const order: readonly JobKind[] = ['form', 'act', 'look', 'pick', 'out'];
        return this.#drafts.toSorted((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    }
    #take(test: (control: Control) => boolean): readonly Control[] {
        const found = [...this.#left].filter((control) => test(control));
        for (const control of found) this.#left.delete(control);
        return found;
    }
    #add(kind: JobKind, name: string, controls: readonly Part[]): void {
        this.#drafts.push({ path: this.page.path, kind, name, controls });
    }
    /** What a bare word such as 삭제 is about, as far as the page says so. */
    #object({ action, name }: Control): string {
        const { noun } = this.page;
        const named = noun === '상품' || noun.endsWith(name.replace(/하기$/u, ''));
        if (named || noun === '') return noun;
        const place = placeOf(action);
        return isDeed(place) ? '' : place;
    }
    #outside(): void {
        const links = this.#take(({ item }) => item.outcome === 'out');
        for (const control of links) {
            const { name } = control;
            const words = isDeed(name) ? withObject(name, this.#object(control)) : name;
            this.#add('out', words.endsWith('기') ? words : words + ' 열기', [plain(control)]);
        }
    }
    #forms(): void {
        const known = Map.groupBy(this.#left, ({ action }) => formOf(action));
        const loose = (known.get(null) ?? []).filter(({ action }) => action.kind === 'fill');
        for (const [form, group] of known) {
            const all = form === null ? loose : group;
            if (!all.some(({ action }) => action.kind === 'fill')) continue;
            for (const control of all) this.#left.delete(control);
            this.#form(
                all,
                cleanName(
                    form
                        ?.split(' / ')
                        .at(-1)
                        ?.replace(/^form ?/iu, '') ?? ''
                )
            );
        }
    }
    #form(group: readonly Control[], title: string): void {
        const own = group.find((control) => !isField(control) && isPress(control));
        // The button that sends a form often stands outside of it.
        const near = [...this.#left].find((control) => !isField(control) && isPress(control));
        const press = own ?? near;
        if (press) this.#left.delete(press);
        const all = press && !own ? [...group, press] : group;
        const parts = all.map((control): Part => {
            const part = control === press ? 'press' : isField(control) ? 'field' : 'inside';
            return { control, part };
        });
        const names = group.map(({ name }) => name).filter((name) => name !== '');
        const name = press
            ? this.#formName(press, own !== undefined, title)
            : together(names, '입력하기');
        this.#add('form', name, [...parts, ...this.#open(all)]);
    }
    #formName(press: Control, own: boolean, title: string): string {
        const about = title || this.page.title;
        if (!isDeed(press.name)) return about + ' 작성하기';
        if (!own && isDeed(about)) return deed(about);
        return withObject(press.name, title || this.page.noun);
    }
    #choices(): void {
        const found = this.#take((control) => isField(control) || isChoice(control.name));
        if (found.length === 0) return;
        const names = found.map(({ name }) => name).filter((name) => name !== '' && !isPager(name));
        const title = names.length > 0 ? together(names, '고르기') : this.page.noun + ' 쪽 넘기기';
        this.#add(
            'pick',
            title,
            found.map((control) => plain(control))
        );
    }
    #behind({ dialog }: Control): readonly Control[] {
        return this.dialogs.get(dialog?.id ?? '') ?? [];
    }
    #open(controls: readonly Control[]): readonly Part[] {
        return controls.flatMap((opener) => {
            const inside = this.#behind(opener);
            this.dialogs.delete(opener.dialog?.id ?? '');
            return inside.map((control) => {
                const part = isField(control) ? 'field' : isPress(control) ? 'press' : 'inside';
                return { control, part };
            });
        });
    }
    /** Buttons that do something, directly or after a dialog has asked. */
    #deeds(): void {
        const found = this.#take(
            (control) =>
                !control.own &&
                (isDeed(control.name) || this.#behind(control).some((item) => isWork(item)))
        );
        const names = Map.groupBy(found, (control) => this.#deedName(control));
        for (const [name, controls] of names) {
            const inside = this.#open(controls);
            const kind = inside.some(({ part }) => part === 'field') ? 'form' : 'act';
            this.#add(kind, name, [...controls.map((control) => plain(control)), ...inside]);
        }
    }
    #deedName(control: Control): string {
        const title = cleanName(control.dialog?.name ?? '').replace(/ ?(?:확인|창|팝업)$/u, '');
        if (title !== '' && isDeed(title)) return withObject(deed(title), this.#object(control));
        return withObject(control.name, this.#object(control));
    }
    /** Everything else shows more: texts that unfold, details and parts of a long page. */
    #looks(): void {
        const parts = this.#take(({ own }) => own);
        // One or two links to a part of the same page are a shortcut, not a function.
        if (parts.length > 2) this.#look(parts);
        else this.skipped.push(...parts);
        // Drawn shapes have a color and a place instead of a name.
        const drawn = this.#take(({ action }) => action.visual !== undefined);
        const count = String(drawn.length);
        if (drawn.length > 0)
            this.#add(
                'look',
                '그림 속 ' + count + '곳 눌러 보기',
                drawn.map((control) => plain(control))
            );
        const others = this.#take(() => true);
        if (others.length > 0) this.#look(others);
    }
    #look(controls: readonly Control[]): void {
        const inside = this.#open(controls).map(
            ({ control }): Part => ({ control, part: 'inside' })
        );
        const names = controls.map(({ name }) => name);
        const folded = controls.every((control) => unfolds(control));
        const title = together(names, folded ? '펼쳐 보기' : '보기');
        this.#add('look', title, [...controls.map((control) => plain(control)), ...inside]);
    }
}

/** The functions of one page. Controls that are none are handed back. */
export function draftJobs(
    controls: readonly Control[],
    dialogs: Dialogs,
    page: Page
): { readonly drafts: readonly Draft[]; readonly skipped: readonly Control[] } {
    const jobs = new PageJobs(controls, dialogs, page);
    const drafts = jobs.build();
    return { drafts, skipped: jobs.skipped };
}
