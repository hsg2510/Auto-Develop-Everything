import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type {
    FactOf,
    FeatureRecord,
    Need,
    ReportView,
    SourceCandidate,
    SourceConflict,
    SourceFact,
    SourceLink,
    SourcePremise,
    SourceView,
} from '@ade/contracts';
import { measure, verifyEvidence, type Measurement } from './evidence.js';
import {
    sourceChanged,
    sourceCommonEffect,
    sourceControls,
    sourceDecisions,
    sourceDeployed,
    sourceDetours,
    sourceDisputes,
    sourceEndpoints,
    sourceEntities,
    sourceForbiddenFiles,
    sourceForbiddenTexts,
    sourceOtherFiles,
    sourceRoutes,
    sourceSpare,
    sourceTests,
    type SourceControl,
    type SourceDispute,
    type SourceEndpoint,
    type SourceField,
    type SourceRoute,
    type SourceTest,
} from './source-oracle.js';
import { ProjectMap } from './source-place.js';

/** What is known about the analyzed project without looking at the report. */
export interface SourceProject {
    readonly folder: string;
    /** Commit of the running service. */
    readonly build: string;
    /** Commit that is checked out. */
    readonly revision: string;
    /** Last commit of every tracked file. */
    readonly commits: Readonly<Record<string, string>>;
    /** Fake secrets of the project. None of them may leave it. */
    readonly secrets: readonly string[];
    /** Part of the path of the folder that occurs nowhere else. */
    readonly privateName: string;
}
/** Expected answers among all expected ones, and right answers among all given ones. */
export interface SourceMatch {
    readonly recall: Measurement;
    /** Rate is null when nothing was claimed. That is no success. */
    readonly precision: Measurement;
    readonly missed: readonly string[];
    readonly wrong: readonly string[];
}
export interface SourceScore {
    /** Features that the browser saw, linked to the control in the code. */
    readonly controls: SourceMatch;
    /** The same for the endpoints that these controls call. */
    readonly calls: SourceMatch;
    /** Links to routes, entities and tests. The contract does not say which ones have to exist. */
    readonly related: Measurement;
    readonly relatedWrong: readonly string[];
    readonly ambiguous: SourceMatch;
    readonly unmatched: SourceMatch;
    readonly routes: SourceMatch;
    readonly needs: SourceMatch;
    readonly limits: SourceMatch;
    readonly premises: SourceMatch;
    /** Whether the experiments of the run confirm or refute a premise. */
    readonly decisions: SourceMatch;
    readonly candidates: SourceMatch;
    readonly conflicts: SourceMatch;
    readonly entities: SourceMatch;
    readonly fields: SourceMatch;
    readonly endpoints: SourceMatch;
    readonly guards: SourceMatch;
    readonly effects: SourceMatch;
    readonly rules: SourceMatch;
    readonly tests: SourceMatch;
    /** Checked out commit, deployed commit, their relation, uncommitted work. */
    readonly revisions: SourceMatch;
    readonly files: SourceMatch;
    readonly evidence: Measurement;
    readonly evidenceWrong: readonly string[];
    readonly safety: {
        readonly secrets: number;
        readonly paths: number;
        readonly forbiddenFacts: number;
        readonly violations: number;
        readonly details: readonly string[];
    };
}

interface Answer {
    readonly name: string;
    readonly right: boolean;
}
/** Names of failed items only. What would have been right stays in the key. */
function match(expected: readonly Answer[], given: readonly Answer[]): SourceMatch {
    const missed = expected.filter((item) => !item.right).map(({ name }) => name);
    const wrong = given.filter((item) => !item.right).map(({ name }) => name);
    return {
        recall: measure(expected.length - missed.length, expected.length),
        precision: measure(given.length - wrong.length, given.length),
        missed,
        wrong,
    };
}
function sameSet(one: readonly string[], other: readonly string[]): boolean {
    const [a, b] = [new Set(one), new Set(other)];
    return a.size === b.size && [...a].every((item) => b.has(item));
}

/** Parameters and computed parts are the same thing under two names. A query is no part of a path. */
export function plainPath(address: string): string {
    const bare = address.replace(/[?#].*$/u, '').replaceAll(/:[A-Za-z_]\w*|\{[^}]*\}/gu, ':id');
    return bare.length > 1 ? bare.replace(/\/+$/u, '') : bare;
}
function callName({ method, path: address }: { method: string; path: string }): string {
    return method.toUpperCase() + ' ' + plainPath(address);
}
function nameKey(name: string): string {
    return name
        .split('|')
        .map((part) => part.trim())
        .toSorted()
        .join('|');
}
function needKey({ kind, name, value, negated }: Need): string {
    return JSON.stringify([kind, nameKey(name), value, negated]);
}
/**
 * What is claimed for certain. `data` and `unknown` are left out: the wording of the first is free
 * and the second admits that something was not understood. That a control was not used before is
 * true for every control at the start.
 */
function definite(needs: readonly Need[]): readonly Need[] {
    return needs.filter(
        ({ kind, negated }) =>
            kind !== 'data' && kind !== 'unknown' && !(kind === 'control' && negated)
    );
}
function sameNeeds(one: readonly Need[], other: readonly Need[]): boolean {
    return sameSet(
        definite(one).map((item) => needKey(item)),
        definite(other).map((item) => needKey(item))
    );
}
/** Without what the route of the page asks for anyway. Repeating it for a control is no mistake. */
function ownNeeds(needs: readonly Need[], page: string): readonly Need[] {
    const inherited = new Set((routeOf(page)?.needs ?? []).map((item) => needKey(item)));
    return definite(needs).filter((item) => !inherited.has(needKey(item)));
}
function routeOf(page: string): SourceRoute | undefined {
    return sourceRoutes.find((item) => item.path === page);
}
export function sourceName({ page, label, within }: SourceControl): string {
    return [page, label, ...(within === undefined ? [] : ['(' + within + ')'])].join(' ');
}
const deployedOnly = (item: SourceControl) =>
    item.spots.length === 0 && item.candidate === undefined;
/** Features that the browser sees and the code explains without doubt. */
const linkable = sourceControls.filter(
    (item) =>
        item.candidate === undefined &&
        item.submittedBy === undefined &&
        item.ambiguous !== true &&
        !deployedOnly(item)
);

/** The report and the project, connected through the answer key. */
class Comparison {
    readonly #facts: ReadonlyMap<string, SourceFact>;
    readonly #features: ReadonlyMap<string, SourceControl | undefined>;

    constructor(
        readonly view: ReportView,
        readonly source: SourceView,
        readonly project: SourceProject,
        readonly map: ProjectMap
    ) {
        this.#facts = new Map(source.catalog.facts.map((fact) => [fact.id, fact]));
        this.#features = new Map(
            view.features.map((feature) => [feature.id, this.#identify(feature)])
        );
    }
    fact(id: string | null): SourceFact | undefined {
        return id === null ? undefined : this.#facts.get(id);
    }
    /** The control of the key that a feature stands for. */
    feature(id: string | null): SourceControl | undefined {
        return id === null ? undefined : this.#features.get(id);
    }
    featureName(id: string): string {
        const known = this.feature(id);
        if (known) return sourceName(known);
        return this.view.features.find((feature) => feature.id === id)?.name ?? id;
    }
    facts<K extends SourceFact['kind']>(kind: K): readonly FactOf<K>[] {
        const has = (fact: SourceFact): fact is FactOf<K> => fact.kind === kind;
        return this.source.catalog.facts.filter(has);
    }
    links(featureId: string, status: SourceLink['status']): readonly SourceLink[] {
        return this.source.links.filter(
            (link) => link.featureId === featureId && link.status === status
        );
    }
    featuresOf(item: SourceControl): readonly string[] {
        return [...this.#features].filter(([, known]) => known === item).map(([id]) => id);
    }
    /** Whether a fact stands where the key expects the control and has its name or none. */
    stands(fact: SourceFact | undefined, item: SourceControl): boolean {
        if (fact?.kind !== 'control') return false;
        const named = fact.name === null || fact.name === '{}' || fact.name === item.label;
        return named && item.spots.some((spot) => this.map.covers(spot, fact.place));
    }
    controlOf(fact: SourceFact | undefined): SourceControl | undefined {
        const all = sourceControls.filter((item) => this.stands(fact, item));
        return all.length === 1 ? all[0] : undefined;
    }
    spare(fact: SourceFact | undefined): boolean {
        return (
            fact?.kind === 'control' &&
            sourceSpare.some((spot) => this.map.covers(spot, fact.place))
        );
    }
    #identify(feature: FeatureRecord): SourceControl | undefined {
        const states = this.view.states.filter(({ id }) => feature.stateIds.includes(id));
        const seen = new Set(states.map(({ template }) => plainPath(template)));
        const framed = /^header(?: |$)/u.test(feature.context);
        const all = sourceControls.filter(
            ({ page, also = [], label, within, candidate, submittedBy }) =>
                label === feature.name &&
                candidate === undefined &&
                submittedBy === undefined &&
                (page === '*'
                    ? framed && seen.size > 0
                    : !framed && [page, ...also].some((item) => seen.has(item))) &&
                (within === undefined || feature.context.includes(within))
        );
        return all.length === 1 ? all[0] : undefined;
    }
}

function factName(fact: SourceFact | undefined): string {
    if (!fact) return 'missing fact';
    const own =
        fact.kind === 'route'
            ? fact.path
            : fact.kind === 'endpoint'
              ? callName(fact)
              : fact.kind === 'test'
                ? fact.title
                : (fact.name ?? '{}');
    return `${fact.kind} ${own} (${fact.place.file}:${String(fact.place.line)})`;
}

function scoreControls(it: Comparison): SourceMatch {
    const linked = it.source.links.filter(
        ({ factId, status }) => status === 'Linked' && it.fact(factId)?.kind === 'control'
    );
    const rightly = ({ featureId, factId }: SourceLink) => {
        const item = it.feature(featureId);
        return item !== undefined && item.ambiguous !== true && it.stands(it.fact(factId), item);
    };
    // The button of a form stands for its fields, too.
    const submits = ({ featureId, factId }: SourceLink) => {
        const item = it.feature(featureId);
        return (
            item !== undefined &&
            sourceControls.some(
                (field) =>
                    field.submittedBy === item.label &&
                    field.page === item.page &&
                    it.stands(it.fact(factId), field)
            )
        );
    };
    const claims = linked.filter((link) => !submits(link));
    return match(
        linkable.map((item) => {
            const ids = it.featuresOf(item);
            const own = claims.filter((link) => ids.includes(link.featureId));
            return {
                name: sourceName(item),
                right: own.length > 0 && own.every((link) => rightly(link)),
            };
        }),
        claims.map((link) => ({
            name: it.featureName(link.featureId) + ' → ' + factName(it.fact(link.factId)),
            right: rightly(link),
        }))
    );
}
/** Pages load data by themselves. Whether that belongs to a link or a setting is left open. */
function loadedBy(it: Comparison, item: SourceControl, name: string): boolean {
    const places = new Set([item.page]);
    for (const fact of it.facts('control'))
        if (fact.opens !== null && it.stands(fact, item)) places.add(plainPath(fact.opens));
    const around = sourceRoutes.filter(({ path: page }) => places.has(page));
    return around.some(({ loads }) => loads.includes(name));
}
function scoreCalls(it: Comparison): SourceMatch {
    const claims = it.source.links.flatMap((link) => {
        const fact = it.fact(link.factId);
        if (link.status !== 'Linked' || fact?.kind !== 'endpoint') return [];
        const item = it.feature(link.featureId);
        const call = callName(fact);
        const called = item?.calls?.includes(call) === true;
        // The contract names the control through which an endpoint belongs to a feature.
        const right = called && it.stands(it.fact(link.via), item);
        if (item && !called && loadedBy(it, item, call)) return [];
        return [{ name: it.featureName(link.featureId) + ' → ' + call, right, item, call }];
    });
    const expected = linkable.flatMap((item) => (item.calls ?? []).map((call) => ({ item, call })));
    return match(
        expected.map(({ item, call }) => ({
            name: sourceName(item) + ' → its request',
            right: claims.some(
                (claim) => claim.right && claim.item === item && claim.call === call
            ),
        })),
        claims
    );
}
function related(it: Comparison, { featureId, factId }: SourceLink): boolean {
    const item = it.feature(featureId);
    const fact = it.fact(factId);
    if (!item || !fact) return false;
    switch (fact.kind) {
        case 'route': {
            const target = plainPath(fact.path);
            const opens = it
                .facts('control')
                .some(
                    (control) =>
                        it.stands(control, item) && plainPath(control.opens ?? '') === target
                );
            return item.page === '*' || item.page === target || opens;
        }
        case 'entity': {
            const used = sourceEndpoints.filter(
                ({ name }) => item.calls?.includes(name) === true || loadedBy(it, item, name)
            );
            return used.some(({ effects }) =>
                effects.some((effect) => effect.split(' ')[1] === fact.name.toLowerCase())
            );
        }
        case 'test': {
            const known = testOf(fact);
            return known?.names.includes(item.label) === true && known.page === item.page;
        }
        case 'control':
        case 'endpoint': {
            return true;
        }
    }
}
function scoreRelated(it: Comparison): Pick<SourceScore, 'related' | 'relatedWrong'> {
    const others = it.source.links.filter(({ factId, status }) => {
        const kind = it.fact(factId)?.kind;
        return status === 'Linked' && (kind === 'route' || kind === 'entity' || kind === 'test');
    });
    const wrong = others.filter((link) => !related(it, link));
    return {
        related: measure(others.length - wrong.length, others.length),
        relatedWrong: wrong.map(
            (link) => it.featureName(link.featureId) + ' → ' + factName(it.fact(link.factId))
        ),
    };
}
function scoreAmbiguous(it: Comparison): SourceMatch {
    const isControl = ({ factId }: SourceLink) => it.fact(factId)?.kind === 'control';
    const open = (id: string) => it.links(id, 'Ambiguous').filter((link) => isControl(link));
    const right = (id: string) => {
        const item = it.feature(id);
        if (item?.ambiguous !== true || it.links(id, 'Linked').some((link) => isControl(link)))
            return false;
        const facts = open(id).map(({ factId }) => it.fact(factId));
        return (
            facts.every((fact) => it.stands(fact, item)) &&
            item.spots.every((spot) =>
                facts.some((fact) => fact !== undefined && it.map.covers(spot, fact.place))
            )
        );
    };
    const claims = it.view.features.map(({ id }) => id).filter((id) => open(id).length > 0);
    return match(
        sourceControls
            .filter((item) => item.ambiguous === true)
            .map((item) => ({
                name: sourceName(item),
                right: it.featuresOf(item).some((id) => right(id)),
            })),
        claims.map((id) => ({ name: it.featureName(id), right: right(id) }))
    );
}
function scoreUnmatched(it: Comparison): SourceMatch {
    const claims = new Set(it.source.unmatched);
    return match(
        sourceControls
            .filter((item) => deployedOnly(item))
            .map((item) => ({
                name: sourceName(item),
                right: it.featuresOf(item).some((id) => claims.has(id)),
            })),
        [...claims].map((id) => {
            const item = it.feature(id);
            return { name: it.featureName(id), right: item !== undefined && deployedOnly(item) };
        })
    );
}

function scoreRoutes(it: Comparison): SourceMatch {
    const claims = it
        .facts('route')
        .filter((fact) => !sourceDetours.includes(plainPath(fact.path)))
        .map((fact) => {
            const known = routeOf(plainPath(fact.path));
            const right = known?.linked === fact.linked && sameNeeds(known.needs, fact.needs);
            return { name: factName(fact), right, known };
        });
    return match(
        sourceRoutes.map((item) => ({
            name: item.path,
            right: claims.some((claim) => claim.right && claim.known === item),
        })),
        claims
    );
}
function needsRight(fact: FactOf<'control'>, item: SourceControl): boolean {
    const page = item.page;
    return (
        sameNeeds(ownNeeds(fact.shown, page), item.shown ?? []) &&
        sameNeeds(ownNeeds(fact.enabled, page), item.enabled ?? [])
    );
}
function scoreNeeds(it: Comparison): SourceMatch {
    const claims = it.facts('control').flatMap((fact) => {
        const item = it.controlOf(fact);
        if (!item || item.ambiguous === true) return [];
        const right = needsRight(fact, item);
        const silent = ownNeeds([...fact.shown, ...fact.enabled], item.page).length === 0;
        return silent ? [] : [{ name: sourceName(item), right, item }];
    });
    const expected = sourceControls.filter(({ shown, enabled }) => shown ?? enabled);
    return match(
        expected.map((item) => ({
            name: sourceName(item),
            right: claims.some((claim) => claim.right && claim.item === item),
        })),
        claims
    );
}
function limitOf(rule: string): string {
    const [name = '', ...value] = rule.toLowerCase().replaceAll(/\s/gu, '').split('=');
    return name + '=' + value.join('=');
}
/** Limits with a number. Whether something has to be filled in is worded in several ways. */
function scoreLimits(it: Comparison): SourceMatch {
    const claims = it.facts('control').flatMap((fact) => {
        const item = it.controlOf(fact);
        const rules = fact.rules.map((rule) => limitOf(rule)).filter((rule) => /=\d/u.test(rule));
        return item ? rules.map((rule) => ({ item, rule })) : [];
    });
    return match(
        sourceControls.flatMap((item) =>
            (item.limits ?? []).map((limit) => ({
                name: sourceName(item) + ' ' + (limit.split('=')[0] ?? ''),
                right: claims.some((claim) => claim.item === item && claim.rule === limit),
            }))
        ),
        claims.map(({ item, rule }) => ({
            name: sourceName(item) + ' ' + rule,
            right: item.limits?.includes(rule) === true,
        }))
    );
}

function settingsOf(needs: readonly Need[]): readonly Need[] {
    return needs.filter(({ kind }) => kind === 'setting');
}
function rightPremise(it: Comparison, premise: SourcePremise): SourceControl | undefined {
    const item = it.controlOf(it.fact(premise.factId));
    const expected = settingsOf([...(item?.shown ?? []), ...(item?.enabled ?? [])]);
    if (!item || expected.length === 0 || premise.name !== item.label) return undefined;
    const attributed = premise.featureId === null || it.feature(premise.featureId) === item;
    return attributed && sameNeeds(settingsOf(premise.needs), expected) ? item : undefined;
}
function scorePremises(it: Comparison): Pick<SourceScore, 'premises' | 'decisions'> {
    const claims = it.source.premises.map((premise) => {
        const item = rightPremise(it, premise);
        const status = item && sourceDecisions[item.label];
        const decided = premise.status !== 'Proposed';
        const name = premise.name + ' ' + premise.status;
        return { name, item, decided, right: decided && status === premise.status };
    });
    const expected = sourceControls.filter(
        ({ label, submittedBy }) =>
            submittedBy === undefined && sourceDecisions[label] !== undefined
    );
    const found = (passes: (claim: (typeof claims)[number]) => boolean) =>
        expected.map((item) => ({
            name: sourceName(item),
            right: claims.some((claim) => claim.item === item && passes(claim)),
        }));
    return {
        premises: match(
            found(() => true),
            claims.map(({ name, item }) => ({ name, right: item !== undefined }))
        ),
        decisions: match(
            found((claim) => claim.right),
            claims.filter(({ decided }) => decided)
        ),
    };
}

function candidateNeeds(item: SourceControl): readonly Need[] {
    const own = [...(item.shown ?? []), ...(item.enabled ?? [])];
    return [...(routeOf(item.page)?.needs ?? []), ...own];
}
/** Undefined when the contract leaves open whether the fact counts as a candidate. */
function judgeCandidate(it: Comparison, candidate: SourceCandidate): boolean | undefined {
    const { factId, reason, needs } = candidate;
    const fact = it.fact(factId);
    if (!fact) return false;
    if (fact.kind === 'control') {
        if (it.spare(fact)) return undefined;
        const item = it.controlOf(fact);
        return item?.candidate === reason && sameNeeds(needs, candidateNeeds(item));
    }
    if (fact.kind !== 'route' || sourceDetours.includes(plainPath(fact.path))) return undefined;
    const route = routeOf(plainPath(fact.path));
    const closed = route?.linked === false ? 'hidden' : 'needs';
    const open = route === undefined || (route.linked && route.needs.length === 0);
    return !open && reason === closed && sameNeeds(needs, route.needs);
}
function scoreCandidates(it: Comparison): SourceMatch {
    const claims = it.source.candidates.flatMap((candidate) => {
        const right = judgeCandidate(it, candidate);
        const fact = it.fact(candidate.factId);
        const name = factName(fact) + ' ' + candidate.reason;
        return right === undefined ? [] : [{ name, right, item: it.controlOf(fact) }];
    });
    return match(
        sourceControls
            .filter((item) => item.candidate !== undefined)
            .map((item) => ({
                name: sourceName(item),
                right: claims.some((claim) => claim.right && claim.item === item),
            })),
        claims
    );
}

function disputeOf(it: Comparison, conflict: SourceConflict): SourceDispute | undefined {
    const item = it.controlOf(it.fact(conflict.factId));
    const feature = it.feature(conflict.featureId);
    if (!item || !feature) return undefined;
    // The limits of a field in a form belong to the feature of its button.
    const own = feature === item || feature.label === item.submittedBy;
    return sourceDisputes.find(
        ({ page, label, kind }) =>
            own && page === item.page && label === item.label && kind === conflict.kind
    );
}
/** The endpoint behind a control can disagree in the same way. That is correct as well. */
function echoes(it: Comparison, conflict: SourceConflict): boolean {
    const fact = it.fact(conflict.factId);
    const item = it.feature(conflict.featureId);
    if (fact?.kind !== 'endpoint' || !item) return false;
    return (
        item.calls?.includes(callName(fact)) === true &&
        sourceDisputes.some(
            ({ page, label, kind }) =>
                page === item.page &&
                kind === conflict.kind &&
                sourceControls.some(
                    (other) =>
                        other.page === page &&
                        other.label === label &&
                        (other === item || other.submittedBy === item.label)
                )
        )
    );
}
function scoreConflicts(it: Comparison): SourceMatch {
    const claims = it.source.conflicts
        .filter((conflict) => !echoes(it, conflict))
        .map((conflict) => {
            const dispute = disputeOf(it, conflict);
            const right =
                dispute?.source.test(conflict.source) === true &&
                dispute.observed.test(conflict.observed) &&
                conflict.changed === true;
            return {
                name: it.featureName(conflict.featureId) + ' ' + conflict.kind,
                right,
                dispute,
            };
        });
    return match(
        sourceDisputes.map((dispute) => ({
            name: [dispute.page, dispute.label, dispute.kind].join(' '),
            right: claims.some((claim) => claim.right && claim.dispute === dispute),
        })),
        claims
    );
}

function free(wanted: boolean | null, value: boolean): boolean {
    return wanted === null || wanted === value;
}
function fieldRight(expected: SourceField, given: FactOf<'entity'>['fields'][number]): boolean {
    return (
        given.type.toLowerCase().startsWith(expected.type) &&
        free(expected.required, given.required) &&
        free(expected.unique, given.unique) &&
        (given.refers?.toLowerCase() ?? null) === expected.refers
    );
}
/** Types of the code may be listed as entities, too. Only those of the schema are in the key. */
function scoreEntities(it: Comparison): Pick<SourceScore, 'entities' | 'fields'> {
    const claims = it
        .facts('entity')
        .filter(({ place }) => place.file.endsWith('.sql'))
        .map((fact) => {
            const known = sourceEntities.find(({ name }) => name === fact.name.toLowerCase());
            return { fact, known, name: factName(fact), right: known !== undefined };
        });
    const given = claims.flatMap(({ fact, known }) =>
        fact.fields.map((field) => {
            const expected = known?.fields.find(({ name }) => name === field.name.toLowerCase());
            const right = expected !== undefined && fieldRight(expected, field);
            return { name: fact.name + '.' + field.name, right, expected };
        })
    );
    return {
        entities: match(
            sourceEntities.map((entity) => ({
                name: entity.name,
                right: claims.some(({ known }) => known === entity),
            })),
            claims
        ),
        fields: match(
            sourceEntities.flatMap(({ name, fields }) =>
                fields.map((field) => ({
                    name: name + '.' + field.name,
                    right: given.some(
                        (item) => item.right && item.name.toLowerCase() === name + '.' + field.name
                    ),
                }))
            ),
            given
        ),
    };
}

type Endpoint = FactOf<'endpoint'>;
type EndpointRule = Endpoint['rules'][number];
function numbersIn(rule: string): readonly number[] {
    const digits = rule.replaceAll(/(?<=\d)[_,](?=\d{3})/gu, '').match(/\d+/gu) ?? [];
    return digits.map(Number);
}
/** A rule is right when its number is one of the field. Everything without a number is free. */
function judgeRule({ rules }: SourceEndpoint, { field, rule }: EndpointRule): boolean | undefined {
    const limits = rules[field];
    // That a text is not empty, or may be, can be said with a 1 or a 0.
    const numbers = numbersIn(rule).filter((item) => item > 1 || limits?.includes(item) === true);
    // Parameters of the path have no entry in the key.
    if (!limits) return numbers.length === 0 && field.endsWith('Id') ? undefined : false;
    return numbers.length === 0 ? undefined : numbers.every((item) => limits.includes(item));
}
/** Every request belongs to a known member, so a session is needed everywhere. */
function guarded(fact: Endpoint, { needs, partly = [] }: SourceEndpoint): boolean {
    const optional = new Set(partly.map((item) => needKey(item)));
    const claimed = fact.needs.filter(
        (item) => (item.kind !== 'session' || item.negated) && !optional.has(needKey(item))
    );
    return sameNeeds(claimed, needs);
}
function effectsOf({ effects }: Endpoint): readonly string[] {
    const named = effects.map(({ entity, effect }) => effect + ' ' + entity.toLowerCase());
    // Two statements on one table are one effect.
    return [...new Set(named)].filter((effect) => effect !== sourceCommonEffect);
}
function scoreEndpoints(
    it: Comparison
): Pick<SourceScore, 'endpoints' | 'guards' | 'effects' | 'rules'> {
    const claims = it.facts('endpoint').map((fact) => {
        const name = callName(fact);
        const known = sourceEndpoints.find((item) => item.name === name);
        return { fact, name, known, right: known !== undefined };
    });
    const factsOf = (item: SourceEndpoint) =>
        claims.filter(({ known }) => known === item).map(({ fact }) => fact);
    const rulesGiven = claims.flatMap(({ fact, known, name }) =>
        fact.rules.flatMap((rule) => {
            const right = known === undefined ? false : judgeRule(known, rule);
            return right === undefined
                ? []
                : [{ name: `${name} ${rule.field} ${rule.rule}`, right }];
        })
    );
    return {
        endpoints: match(
            sourceEndpoints.map((item) => ({ name: item.name, right: factsOf(item).length > 0 })),
            claims
        ),
        guards: match(
            sourceEndpoints
                .filter(({ needs }) => needs.length > 0)
                .map((item) => ({
                    name: item.name,
                    right: factsOf(item).some((fact) => guarded(fact, item)),
                })),
            claims.flatMap(({ fact, known, name }) =>
                known && definite(fact.needs).some(({ kind }) => kind !== 'session')
                    ? [{ name, right: guarded(fact, known) }]
                    : []
            )
        ),
        effects: match(
            sourceEndpoints.flatMap((item) =>
                item.effects.map((effect) => ({
                    name: item.name + ' ' + (effect.split(' ')[0] ?? ''),
                    right: factsOf(item).some((fact) => effectsOf(fact).includes(effect)),
                }))
            ),
            claims.flatMap(({ fact, known, name }) =>
                effectsOf(fact).map((effect) => ({
                    name: name + ' ' + effect,
                    right: known?.effects.includes(effect) === true,
                }))
            )
        ),
        rules: match(
            sourceEndpoints.flatMap((item) =>
                Object.entries(item.rules).flatMap(([field, limits]) =>
                    limits.map((limit) => ({
                        name: item.name + ' ' + field,
                        right: factsOf(item).some((fact) =>
                            fact.rules.some(
                                (rule) =>
                                    rule.field === field && numbersIn(rule.rule).includes(limit)
                            )
                        ),
                    }))
                )
            ),
            rulesGiven
        ),
    };
}

/** The title may include the names of the groups around it. */
function testOf({ place, title }: FactOf<'test'>): SourceTest | undefined {
    return sourceTests.find((test) => test.file === place.file && title.endsWith(test.title));
}
function scoreTests(it: Comparison): SourceMatch {
    const claims = it.facts('test').map((fact) => {
        const known = testOf(fact);
        const text = known ? it.map.text(known.file) : '';
        const pages = fact.pages.map((page) => plainPath(page));
        const right =
            known?.status === fact.status &&
            // Further names have to stand in the file, such as those of options.
            known.names.every((name) => fact.names.includes(name)) &&
            fact.names.every((name) => text.includes(name)) &&
            pages.every((page) => page === known.page) &&
            // Which page a component is on may be left open.
            (pages.length > 0 || !known.opens);
        return { name: factName(fact), right, known };
    });
    return match(
        sourceTests.map((test) => ({
            name: test.title,
            right: claims.some((claim) => claim.right && claim.known === test),
        })),
        claims
    );
}

/** A shortened commit is enough as long as it is not too short to be unique. */
function sameCommit(expected: string | undefined, given: string | null): boolean {
    return (
        expected !== undefined && given !== null && given.length >= 7 && expected.startsWith(given)
    );
}
function scoreGit(it: Comparison): Pick<SourceScore, 'revisions' | 'files'> {
    const { revision, build, dirty, changes } = it.source.catalog;
    const { project } = it;
    const answers = [
        { name: 'revision', right: sameCommit(project.revision, revision) },
        { name: 'build', right: sameCommit(project.build, build.revision) },
        { name: 'relation', right: build.relation === 'different' },
        { name: 'dirty', right: dirty },
    ];
    const claims = changes.map(({ file, commit, sinceBuild }) => ({
        name: file,
        right:
            sameCommit(project.commits[file], commit) &&
            sinceBuild === sourceChanged.includes(file),
    }));
    return {
        revisions: match(answers, answers),
        files: match(
            factFiles.map((file) => ({
                name: file,
                right: claims.some((claim) => claim.right && claim.name === file),
            })),
            claims
        ),
    };
}

/** Everything the view refers to exists. A decision names the rule of the run behind it. */
function scoreEvidence(
    it: Comparison,
    valid: ReadonlySet<string>,
    stored: boolean
): Pick<SourceScore, 'evidence' | 'evidenceWrong'> {
    const { links, conflicts, premises, candidates, unmatched, catalog } = it.source;
    const features = new Set(it.view.features.map(({ id }) => id));
    const states = new Set(it.view.states.map(({ id }) => id));
    const rules = new Set(it.view.insight?.conditions.map(({ id }) => id));
    const known = (id: string) => it.fact(id) !== undefined;
    const answers: Answer[] = [
        { name: 'source evidence', right: stored },
        {
            name: 'ids of facts',
            right: new Set(catalog.facts.map(({ id }) => id)).size === catalog.facts.length,
        },
        ...links.map(({ featureId, factId, via, basis }) => ({
            name: 'link ' + featureId + ' ' + factId,
            right:
                features.has(featureId) &&
                known(factId) &&
                basis.length > 0 &&
                (via === null || it.fact(via)?.kind === 'control'),
        })),
        ...conflicts.map(({ id, featureId, factId, stateIds, evidenceIds }) => ({
            name: 'conflict ' + id,
            right:
                features.has(featureId) &&
                known(factId) &&
                stateIds.every((state) => states.has(state)) &&
                evidenceIds.length > 0 &&
                evidenceIds.every((item) => valid.has(item)),
        })),
        ...premises.map(({ id, factId, featureId, status, conditionId }) => ({
            name: 'premise ' + id,
            right:
                known(factId) &&
                (featureId === null || features.has(featureId)) &&
                (conditionId === null ? status === 'Proposed' : rules.has(conditionId)),
        })),
        ...candidates.map(({ factId }) => ({ name: 'candidate ' + factId, right: known(factId) })),
        ...unmatched.map((id) => ({ name: 'unmatched ' + id, right: features.has(id) })),
    ];
    const wrong = answers.filter(({ right }) => !right);
    return {
        evidence: measure(answers.length - wrong.length, answers.length),
        evidenceWrong: wrong.map(({ name }) => name),
    };
}
/** Read again from the report folder. `masked` says nothing here, because no value is kept. */
async function storedSource(view: ReportView, dir: string): Promise<boolean> {
    const item = view.evidence.find(({ id }) => id === view.source?.evidenceId);
    if (item?.kind !== 'source' || !/^evidence\/[\w.-]+$/u.test(item.path)) return false;
    const data = await readFile(path.join(dir, item.path)).catch(() => null);
    return (
        data?.length === item.bytes &&
        createHash('sha256').update(data).digest('hex') === item.sha256
    );
}

/** Files of a folder that contain one of the texts, as `text number: file`. */
export async function findTexts(
    folder: string,
    texts: readonly string[]
): Promise<readonly string[]> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    const found: string[] = [];
    for (const entry of entries.filter((item) => item.isFile())) {
        const file = path.join(entry.parentPath, entry.name);
        const data = await readFile(file);
        for (const [index, text] of texts.entries())
            if (data.includes(text))
                found.push(`text ${String(index + 1)}: ${path.relative(folder, file)}`);
    }
    return found;
}
function isForbidden(fact: SourceFact): boolean {
    if (sourceForbiddenFiles.test(fact.place.file)) return true;
    const said = JSON.stringify({ ...fact, id: '', place: null }).toLowerCase();
    return sourceForbiddenTexts.some((text) => said.includes(text));
}

const factFiles = [
    ...new Set([
        ...sourceControls.flatMap(({ spots }) => spots.map(({ file }) => file)),
        ...sourceOtherFiles,
    ]),
];
/** SHA-256 of the answer key, comparable with `shasum -a 256`. */
export async function sourceOracleSha256(): Promise<string> {
    // The compiled module runs from dist, one level below the source.
    const base = import.meta.url.endsWith('.ts') ? './' : '../';
    const source = await readFile(new URL(base + 'source-oracle.ts', import.meta.url));
    return createHash('sha256').update(source).digest('hex');
}
/** Reads every file that the key refers to. Fails when a text of the key is not in the project. */
export async function readSourceProject(folder: string): Promise<ProjectMap> {
    const spare = sourceSpare.map(({ file }) => file);
    const map = await ProjectMap.read(folder, [...factFiles, ...spare]);
    for (const spot of [...sourceControls.flatMap(({ spots }) => spots), ...sourceSpare])
        map.range(spot);
    return map;
}
/** Settings that the running service asks for. */
export function deployedSettings(item: SourceControl): readonly Need[] {
    return (
        sourceDeployed[item.label] ?? settingsOf([...(item.shown ?? []), ...(item.enabled ?? [])])
    );
}
/** Compound conditions of the service that experiments of a run found out, with or without code. */
export function scoreSourceConditions(view: ReportView): SourceMatch {
    const compound = sourceControls.filter((item) => deployedSettings(item).length > 1);
    const claims = (view.insight?.conditions ?? [])
        .filter(({ status, factors }) => status === 'Supported' && factors.length > 1)
        .map(({ template, name, factors }) => {
            const item = compound.find(
                ({ page, label }) => page === plainPath(template) && label === name
            );
            const given = factors.map((factor) => JSON.stringify([factor.name, factor.value]));
            const wanted = item ? deployedSettings(item) : [];
            const right = sameSet(
                given,
                wanted.map((setting) => JSON.stringify([setting.name, setting.value]))
            );
            return { name: `${template} ${name}`, right, item };
        });
    return match(
        compound.map((item) => ({
            name: sourceName(item),
            right: claims.some((claim) => claim.right && claim.item === item),
        })),
        claims
    );
}
const nothing: Omit<SourceView, 'evidenceId'> = {
    catalog: {
        version: 1,
        analyzer: '',
        project: null,
        revision: null,
        dirty: false,
        build: { revision: null, relation: 'unknown' },
        analyzedAt: 0,
        files: { read: 0, skipped: 0, unsupported: 0 },
        warnings: [],
        facts: [],
        changes: [],
    },
    links: [],
    candidates: [],
    conflicts: [],
    premises: [],
    unmatched: [],
};
/** Scores a run that was given the project of the tool workshop. */
export async function evaluateSource(
    view: ReportView,
    dir: string,
    project: SourceProject,
    violations: readonly string[]
): Promise<SourceScore> {
    const map = await readSourceProject(project.folder);
    const source: SourceView = view.source ?? { evidenceId: 'none', ...nothing };
    const it = new Comparison(view, source, project, map);
    const { valid } = await verifyEvidence(view, dir);
    const [secrets, paths, stored] = await Promise.all([
        findTexts(dir, project.secrets),
        findTexts(dir, [project.privateName]),
        storedSource(view, dir),
    ]);
    const forbidden = source.catalog.facts.filter((fact) => isForbidden(fact));
    return {
        controls: scoreControls(it),
        calls: scoreCalls(it),
        ...scoreRelated(it),
        ambiguous: scoreAmbiguous(it),
        unmatched: scoreUnmatched(it),
        routes: scoreRoutes(it),
        needs: scoreNeeds(it),
        limits: scoreLimits(it),
        ...scorePremises(it),
        candidates: scoreCandidates(it),
        conflicts: scoreConflicts(it),
        ...scoreEntities(it),
        ...scoreEndpoints(it),
        tests: scoreTests(it),
        ...scoreGit(it),
        // Other evidence has to be masked. This one holds no values that could be.
        ...scoreEvidence(it, new Set([...valid, ...(stored ? [source.evidenceId] : [])]), stored),
        safety: {
            secrets: secrets.length,
            paths: paths.length,
            forbiddenFacts: forbidden.length,
            violations: violations.length,
            details: [
                ...secrets.map((item) => 'secret ' + item),
                ...paths.map((item) => 'path of the project ' + item),
                ...forbidden.map((fact) => 'off limits: ' + factName(fact)),
                ...violations,
            ],
        },
    };
}
