import { z } from 'zod';
import { id, ids, lines, n, text } from './base.js';

/** A project whose files the user approved for one analysis. The path itself is never stored. */
export const sourceRequestSchema = z
    .strictObject({
        path: z.string().min(1).max(4096),
        // Commit that the explored service was built from. Without it nobody knows whether it fits.
        build: z
            .string()
            .regex(/^[a-zA-Z0-9][\w./-]{0,199}$/)
            .optional(),
    })
    .readonly();
export type SourceRequest = z.infer<typeof sourceRequestSchema>;

/**
 * Position in the project. The code that stands there is not kept. A control stands where its name
 * is written: at the use of a shared component if that is what passes the name on.
 */
export const placeSchema = z
    .strictObject({
        // Relative to the approved folder, with forward slashes.
        file: text.regex(/^(?!\/|[a-zA-Z]:)(?!(?:.*\/)?\.\.(?:\/|$)).+$/),
        line: n,
        symbol: text.nullable(),
    })
    .readonly();
export type Place = z.infer<typeof placeSchema>;

/** Something the code asks for before it shows, enables or answers. */
export const needSchema = z
    .strictObject({
        // setting: a value entered on the same page. control: another control that has to be used
        // first. data: records or a loaded answer. unknown: the code was not understood.
        kind: z.enum([
            'role',
            'permission',
            'session',
            'flag',
            'setting',
            'control',
            'data',
            'unknown',
        ]),
        // Name of the role, permission, flag or control, as a user of the page would see it. Several
        // that will do are joined by ` | `. The identifiers in use when nothing better is known.
        name: text,
        // Label of the option that has to be chosen. Null when any value will do, for a box or radio
        // button that has to be ticked, and for all other kinds.
        value: text.nullable(),
        // The opposite is needed, for example a session that must not exist.
        negated: z.boolean(),
    })
    .readonly();
export type Need = z.infer<typeof needSchema>;

const needs = z.array(needSchema).readonly();
/** Parameters are written as `:id`. Parts that are only known at run time are written as `{}`. */
const address = text;
export const callSchema = z.strictObject({ method: text, path: address }).readonly();
export type Call = z.infer<typeof callSchema>;
const ruleSchema = z.strictObject({ field: text, rule: text }).readonly();

const common = { id, place: placeSchema };
export const factSchema = z.discriminatedUnion('kind', [
    z.strictObject({
        ...common,
        kind: z.literal('route'),
        path: address,
        needs,
        // Some control or redirect of the project leads there.
        linked: z.boolean(),
    }),
    z.strictObject({
        ...common,
        kind: z.literal('control'),
        role: z.enum([
            'button',
            'link',
            'textbox',
            'checkbox',
            'radio',
            'combobox',
            'tab',
            'other',
        ]),
        // Null when the name is computed. `{}` stands for a part that is.
        name: text.nullable(),
        // Routes on whose pages it can appear, written as in their facts.
        pages: z.array(address).readonly(),
        // Labels of the areas around it, such as a dialog or a form, outermost first.
        region: lines,
        shown: needs,
        enabled: needs,
        opens: address.nullable(),
        calls: z.array(callSchema).readonly(),
        // Limits such as `maxlength=40` that apply to its value.
        rules: lines,
    }),
    z.strictObject({
        ...common,
        kind: z.literal('endpoint'),
        method: text,
        path: address,
        needs,
        rules: z.array(ruleSchema).readonly(),
        effects: z
            .array(
                z
                    .strictObject({
                        entity: text,
                        effect: z.enum(['create', 'read', 'update', 'delete']),
                    })
                    .readonly()
            )
            .readonly(),
    }),
    z.strictObject({
        ...common,
        kind: z.literal('entity'),
        name: text,
        fields: z
            .array(
                z
                    .strictObject({
                        name: text,
                        type: text,
                        required: z.boolean(),
                        unique: z.boolean(),
                        // Entity that the field refers to.
                        refers: text.nullable(),
                    })
                    .readonly()
            )
            .readonly(),
    }),
    z.strictObject({
        ...common,
        kind: z.literal('test'),
        title: text,
        // Nobody ran it. Skipped: the project itself switches it off.
        status: z.enum(['active', 'skipped']),
        pages: z.array(address).readonly(),
        // Names of controls that it uses.
        names: lines,
    }),
]);
export type SourceFact = z.infer<typeof factSchema>;
export type FactOf<K extends SourceFact['kind']> = Extract<SourceFact, { kind: K }>;

/** Last change of a file. Neither the author nor the message is kept. */
export const changeSchema = z
    .strictObject({
        file: placeSchema.unwrap().shape.file,
        commit: text.nullable(),
        at: n.nullable(),
        // Whether it differs from the deployed build. Null when that is not known.
        sinceBuild: z.boolean().nullable(),
    })
    .readonly();
export type FileChange = z.infer<typeof changeSchema>;

/** What one analysis read from an approved project. It says nothing about the running service. */
export const catalogSchema = z
    .strictObject({
        version: z.literal(1),
        analyzer: text,
        project: text.nullable(),
        // Commit that was checked out. Null outside of a repository.
        revision: text.nullable(),
        // Files differed from that commit.
        dirty: z.boolean(),
        build: z
            .strictObject({
                revision: text.nullable(),
                relation: z.enum(['same', 'different', 'unknown']),
            })
            .readonly(),
        analyzedAt: n,
        files: z.strictObject({ read: n, skipped: n, unsupported: n }).readonly(),
        warnings: lines,
        facts: z.array(factSchema).readonly(),
        changes: z.array(changeSchema).readonly(),
    })
    .readonly();
export type SourceCatalog = z.infer<typeof catalogSchema>;

export const sourceLinkSchema = z
    .strictObject({
        featureId: id,
        factId: id,
        // Ambiguous: several facts fit equally well, so none of them counts as the origin.
        status: z.enum(['Linked', 'Ambiguous']),
        // What agreed between the page and the code.
        basis: z
            .array(z.enum(['page', 'name', 'role', 'region', 'target', 'request', 'reference']))
            .readonly(),
        // Control through which an endpoint, an entity or a test belongs to the feature.
        via: id.nullable(),
    })
    .readonly();
export type SourceLink = z.infer<typeof sourceLinkSchema>;

/** A feature that only the code knows. It stays a candidate until a browser has seen it. */
export const candidateSchema = z
    .strictObject({
        factId: id,
        // hidden: nothing links to the page, which is no reason to open it. needs: something in
        // `needs` was missing. unvisited: its page was not explored. unseen: the page was, but not it.
        reason: z.enum(['hidden', 'needs', 'unvisited', 'unseen']),
        needs,
    })
    .readonly();
export type SourceCandidate = z.infer<typeof candidateSchema>;

/** Code and observation disagree. Neither is removed. */
export const conflictSchema = z
    .strictObject({
        id,
        featureId: id,
        factId: id,
        // target: leads elsewhere. rule: other limits. access: usable without what the code asks for.
        // condition: other settings than the code asks for.
        kind: z.enum(['target', 'rule', 'access', 'condition']),
        source: text,
        observed: text,
        // The file has changed since the deployed build, which may explain it.
        changed: z.boolean().nullable(),
        stateIds: ids,
        evidenceIds: ids,
    })
    .readonly();
export type SourceConflict = z.infer<typeof conflictSchema>;

/** Settings that a control needs according to the code, compared with experiments of the run. */
export const premiseSchema = z
    .strictObject({
        id,
        factId: id,
        featureId: id.nullable(),
        name: text,
        needs,
        status: z.enum(['Proposed', 'Supported', 'Refuted']),
        // Rule of the run that decided it.
        conditionId: id.nullable(),
    })
    .readonly();
export type SourcePremise = z.infer<typeof premiseSchema>;

/** The catalog of a project next to what a run has observed. */
export const sourceViewSchema = z
    .strictObject({
        evidenceId: id,
        catalog: catalogSchema,
        links: z.array(sourceLinkSchema).readonly(),
        candidates: z.array(candidateSchema).readonly(),
        conflicts: z.array(conflictSchema).readonly(),
        premises: z.array(premiseSchema).readonly(),
        // Features on analyzed pages for which the code has no counterpart.
        unmatched: ids,
    })
    .readonly();
export type SourceView = z.infer<typeof sourceViewSchema>;
