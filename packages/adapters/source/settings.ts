import type { Need } from '@ade/contracts';
import type { Term, Terms } from './conditions.js';
import type { Role } from './controls.js';
import type { Change } from './trace.js';
import { literalOf, type StateValue, type Value } from './values.js';

/** A control whose name is known, with what it changes. */
export interface Named {
    readonly role: Role;
    readonly name: string;
    readonly changes: readonly Change[];
    // Label of an option by its value.
    readonly choices: ReadonlyMap<string, string>;
    readonly value: string | null;
}
interface Use {
    readonly control: Named;
    readonly change: Change;
}
type StateTerm = Extract<Term, { kind: 'state' }>;
const fields = new Set<Role>(['textbox', 'combobox', 'checkbox', 'radio', 'other']);
const failure = /err|fail|problem|warning|invalid/iu;
const access = new Set<Need['kind']>(['role', 'permission', 'session', 'flag']);

function samePath(one: readonly string[], other: readonly string[]): boolean {
    return one.length === other.length && one.every((part, index) => part === other[index]);
}
/** Whether a state holds a value from the start. Undefined when nobody knows. */
function startsWith({ initial, path }: StateValue, value: string | null): boolean | undefined {
    if (!initial) return value === null ? false : undefined;
    const start = path.length === 0 ? initial : undefined;
    if (!start) return undefined;
    const literal = literalOf(start);
    if (literal !== undefined)
        return value === null ? literal !== '' && literal !== '0' : literal === value;
    if (start.kind === 'absent') return false;
    return start.kind === 'code' ? word(start) : undefined;
}
function word(value: Extract<Value, { kind: 'code' }>): boolean | undefined {
    const text = value.node.getText();
    if (text === 'true') return true;
    return ['false', 'null', '[]'].includes(text) ? false : undefined;
}
export function unique(needs: readonly Need[]): readonly Need[] {
    return [...new Map(needs.map((need) => [JSON.stringify(need), need])).values()];
}

/** Turns conditions of one page into needs, once every control of the page is known. */
export class Settings {
    readonly #uses = new Map<string, Use[]>();
    constructor(controls: readonly Named[]) {
        for (const control of controls)
            for (const change of control.changes)
                this.#uses.set(change.key, [
                    ...(this.#uses.get(change.key) ?? []),
                    { control, change },
                ]);
    }
    needs(terms: Terms): readonly Need[] {
        return unique(terms.flatMap((term) => this.#need(term)));
    }
    #need(term: Term): readonly Need[] {
        switch (term.kind) {
            case 'need': {
                return [term.need];
            }
            case 'state': {
                return this.#state(term);
            }
            case 'any': {
                return this.#any(term.options.map((option) => this.needs(option)));
            }
            case 'page': {
                return [];
            }
        }
    }
    /** One need that several values meet. What cannot be said that way stays unknown. */
    #any(options: readonly (readonly Need[])[]): readonly Need[] {
        // One way asks for nothing, so nothing is needed.
        if (options.some((needs) => needs.length === 0)) return [];
        const [first, ...others] = options.map((needs) =>
            needs.length === 1 ? needs[0] : undefined
        );
        const alike =
            first !== undefined &&
            others.every((need) => need?.kind === first.kind && need.negated === first.negated);
        const all = unique(options.flat());
        const names = [...new Set(all.map(({ name }) => name))];
        const values = [...new Set(all.map(({ value }) => value))];
        if (first && alike && (names.length === 1 || values.length === 1)) {
            const value = values.includes(null) ? null : values.join(' | ');
            return [{ ...first, name: names.join(' | ').slice(0, 200), value }];
        }
        const name = names.join(' | ').slice(0, 200);
        return [{ kind: 'unknown', name, value: null, negated: false }];
    }

    #state(term: StateTerm): readonly Need[] {
        const { state, otherwise } = term;
        const uses = (this.#uses.get(state.key) ?? []).filter(({ change }) =>
            samePath(change.path, state.path)
        );
        // A field that only clears another one is not where that one is set.
        const settings = uses.filter(
            ({ control, change }) => fields.has(control.role) && !change.empty
        );
        if (settings.length > 0) return this.#settings(term, settings);
        if (access.has(otherwise.kind)) return [otherwise];
        return this.#controls(term, uses);
    }
    #settings({ value, negated }: StateTerm, uses: readonly Use[]): readonly Need[] {
        const single = uses.filter(
            ({ control: { role } }) => role !== 'checkbox' && role !== 'radio'
        );
        if (single.length > 0) {
            const found = single.map(({ control }): Need => {
                const label = value === null ? null : (control.choices.get(value) ?? value);
                return { kind: 'setting', name: control.name, value: label, negated };
            });
            return this.#any(unique(found).map((need) => [need]));
        }
        // A box or button is ticked, so its own label says it all.
        const chosen = uses.filter(
            ({ control, change }) => value === null || value === (change.value ?? control.value)
        );
        const boxes = chosen.length > 0 ? chosen : uses;
        const found = boxes.map(
            ({ control }): Need => ({
                kind: 'setting',
                name: control.name,
                value: null,
                negated,
            })
        );
        return this.#any(unique(found).map((need) => [need]));
    }
    /** Another control has to be used first, unless the page starts that way. */
    #controls(
        { state, value, negated, otherwise }: StateTerm,
        uses: readonly Use[]
    ): readonly Need[] {
        const start = startsWith(state, value);
        if (start !== undefined && start !== negated) return [];
        const leads = uses.filter(({ change }) => {
            if (change.how === 'toggle') return true;
            if (negated) return value === null ? change.empty : change.value !== value;
            return value === null ? !change.empty : change.value === value;
        });
        const names = [...new Set(leads.map(({ control }) => control.name))];
        // What went wrong is an answer of the service and no choice of the visitor.
        if (names.length === 0 || failure.test(state.name)) return [otherwise];
        return [
            { kind: 'control', name: names.join(' | ').slice(0, 200), value: null, negated: false },
        ];
    }
}
