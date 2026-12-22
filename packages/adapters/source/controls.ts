import type { FactOf } from '@ade/contracts';
import type { Terms } from './conditions.js';
import type { Trace } from './trace.js';
import type { BagValue, Value } from './values.js';
import type { Wording } from './wording.js';
import type ts from 'typescript';

export type Role = FactOf<'control'>['role'];
/** Pages on which something can appear. A layout learns them from the pages inside of it. */
export class Scope {
    readonly #paths = new Set<string>();
    constructor(readonly parent?: Scope) {}
    add(path: string): void {
        this.#paths.add(path);
        this.parent?.add(path);
    }
    get paths(): readonly string[] {
        return [...this.#paths];
    }
}
/** Text of another element, which may come later on the page. */
export interface Label {
    readonly names: readonly Wording[];
    readonly origin: ts.Node;
}
export interface Choice {
    readonly value: string;
    readonly label: string;
}
/** A control as it stands on the page, before the labels and settings around it are known. */
export interface Sketch {
    readonly role: Role;
    readonly node: ts.Node;
    readonly scope: Scope;
    readonly own: Label | undefined;
    // Ids of the elements that name it, and its own id, for which a label can stand anywhere.
    readonly naming: readonly string[];
    readonly labels: readonly string[];
    readonly wrapped: Label | undefined;
    readonly last: Label | undefined;
    readonly region: readonly string[];
    readonly shown: Terms;
    readonly enabled: Terms;
    readonly rules: readonly string[];
    readonly trace: Trace;
    readonly opens: string | null;
    // Value of a radio button or box, and the options of a list.
    readonly value: string | null;
    readonly choices: Choice[];
}

const inputs: Readonly<Record<string, Role | null>> = {
    checkbox: 'checkbox',
    radio: 'radio',
    button: 'button',
    submit: 'button',
    reset: 'button',
    image: 'button',
    hidden: null,
    range: 'other',
    color: 'other',
    file: 'other',
};
const roles: Readonly<Record<string, Role>> = {
    button: 'button',
    link: 'link',
    textbox: 'textbox',
    searchbox: 'textbox',
    spinbutton: 'textbox',
    checkbox: 'checkbox',
    switch: 'checkbox',
    menuitemcheckbox: 'checkbox',
    radio: 'radio',
    menuitemradio: 'radio',
    combobox: 'combobox',
    listbox: 'combobox',
    tab: 'tab',
    menuitem: 'other',
    option: 'other',
    treeitem: 'other',
    slider: 'other',
};
const tags: Readonly<Record<string, Role>> = {
    button: 'button',
    textarea: 'textbox',
    select: 'combobox',
    summary: 'other',
};
/** Components of common libraries, whose code is not part of the project. */
const library: readonly (readonly [RegExp, Role])[] = [
    [/^(?:Nav)?Link$|^Anchor$/u, 'link'],
    [/Button$/u, 'button'],
    [
        /^(?:Text(?:Field|Input|Area)?|Input|Textarea|NumberInput|DatePicker|SearchField)$/u,
        'textbox',
    ],
    [/^(?:Checkbox|Switch|Toggle)$/u, 'checkbox'],
    [/^Radio(?:Item)?$/u, 'radio'],
    [/^(?:Native)?Select$/u, 'combobox'],
    [/^Tab$/u, 'tab'],
];
export function libraryRole(tag: string): Role | undefined {
    return library.find(([pattern]) => pattern.test(tag))?.[1];
}
/** Null for elements that nobody can use. */
export function roleOf(
    tag: string,
    props: BagValue,
    read: (value: Value | undefined) => string | undefined
): Role | null {
    const role = roles[read(props.items.get('role')) ?? ''];
    if (role) return role;
    if (tag === 'input') {
        const found = inputs[read(props.items.get('type')) ?? 'text'];
        return found === undefined ? 'textbox' : found;
    }
    if (tag === 'a') return props.items.has('href') ? 'link' : null;
    return tags[tag] ?? null;
}
