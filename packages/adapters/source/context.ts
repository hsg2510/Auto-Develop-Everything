import type ts from 'typescript';
import type { Need } from '@ade/contracts';
import type { Term, Terms } from './conditions.js';
import type { Choice, Label, Scope } from './controls.js';
import type { Trace } from './trace.js';
import type { Env } from './values.js';

export interface Form {
    readonly trace: Trace;
}
/** A page of the service with everything that stands between a visitor and its content. */
export interface Leaf {
    readonly path: string;
    readonly node: ts.Node;
    readonly needs: readonly Need[];
    // What the way to its content asks for, once that is known.
    readonly guards: { terms?: Terms };
}
export interface Context {
    readonly env: Env;
    readonly shown: Terms;
    // What `<details>` asks for everything but its summary.
    readonly fold: Term | undefined;
    readonly enabled: Terms;
    readonly region: readonly string[];
    // The label around a field, which may belong to another component than the field.
    readonly label: Label | undefined;
    readonly scope: Scope;
    readonly form: Form | undefined;
    readonly stack: readonly ts.Node[];
    // Address up to here. Undefined while no page is chosen.
    readonly base: string | undefined;
    readonly leaf: Leaf | undefined;
    // What a layout surrounds.
    readonly outlet: ((ctx: Context) => void) | undefined;
    // Options of the list that is being read.
    readonly choices: Choice[] | undefined;
}
