import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
    reportSchema,
    type ConditionRule,
    type Evidence,
    type FactOf,
    type FeatureRecord,
    type Need,
    type ReportView,
    type SourceFact,
    type SourceLink,
    type SourceView,
    type UIState,
} from '@ade/contracts';
import {
    evaluateSource,
    measure,
    readSourceProject,
    scoreSourceConditions,
    sourceChanged,
    sourceControls,
    sourceDecisions,
    sourceDisputes,
    sourceEndpoints,
    sourceEntities,
    sourceOracleSha256,
    sourceRoutes,
    sourceTests,
    type SourceControl,
    type SourceProject,
    type SourceScore,
} from './index.js';
import { discovered, report, screen, serviceId, runId } from './testing/builders.js';

let root = '';
let dir = '';
let project: SourceProject;
let ideal: ReportView;

const commit = 'c'.repeat(40);
const app = path.resolve(import.meta.dirname, '../fixture-source/app');

/** The project as somebody would have it, without its history. */
async function copyProject(): Promise<string> {
    const folder = path.join(root, 'private-place', 'project');
    await cp(app, folder, { recursive: true });
    const files = await readdir(folder, { recursive: true, withFileTypes: true });
    for (const { parentPath, name } of files)
        if (name.endsWith('.txt'))
            await rename(path.join(parentPath, name), path.join(parentPath, name.slice(0, -4)));
    return folder;
}
beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'ade-source-scoring-'));
    dir = path.join(root, 'report');
    await mkdir(path.join(dir, 'evidence'), { recursive: true });
    const folder = await copyProject();
    const files = await readdir(folder, { recursive: true });
    const commits = Object.fromEntries(files.map((file) => [file, commit]));
    project = {
        folder,
        build: 'b'.repeat(40),
        revision: 'a'.repeat(40),
        commits,
        secrets: ['key_fake_1', 'key_fake_2'],
        privateName: 'private-place',
    };
    ideal = await perfect();
});
afterAll(() => rm(root, { recursive: true, force: true }));

const seen = sourceControls.filter(
    (item) => item.candidate === undefined && item.submittedBy === undefined
);
function keyOf({ page, label, within = '' }: SourceControl): string {
    return createHash('sha256').update([page, label, within].join('|')).digest('hex').slice(0, 12);
}
function featureOf(item: SourceControl): FeatureRecord {
    const context = item.page === '*' ? 'header / nav' : (item.within ?? 'main');
    const stateIds = [stateId(item.page === '*' ? '/' : item.page)];
    return discovered('f-' + keyOf(item), { name: item.label, context, actionIds: [], stateIds });
}
function stateId(page: string): string {
    return 's-' + createHash('sha256').update(page).digest('hex').slice(0, 12);
}
const place = (file: string, line = 1) => ({ file, line, symbol: null });
function needsOf(item: SourceControl): readonly Need[] {
    return [...(item.shown ?? []), ...(item.enabled ?? [])];
}
const settings = (item: SourceControl) => needsOf(item).filter(({ kind }) => kind === 'setting');
const factId = (item: SourceControl, at = 0) => 'c-' + keyOf(item) + '-' + String(at);
const endpointId = (name: string) =>
    'e-' + String(sourceEndpoints.findIndex((e) => e.name === name));

async function controlFacts(): Promise<readonly SourceFact[]> {
    const map = await readSourceProject(project.folder);
    return sourceControls.flatMap((item) => {
        const spots = item.ambiguous === true ? item.spots : item.spots.slice(0, 1);
        return spots.map(
            (spot, at): SourceFact => ({
                id: factId(item, at),
                kind: 'control',
                place: place(spot.file, map.range(spot).from),
                role: 'button',
                name: item.label,
                pages: [item.page],
                region: [],
                shown: item.shown ?? [],
                enabled: item.enabled ?? [],
                opens: null,
                calls: [],
                rules: item.limits ?? [],
            })
        );
    });
}
function otherFacts(): readonly SourceFact[] {
    const routes = sourceRoutes.map(
        (route, at): SourceFact => ({
            id: 'r-' + String(at),
            kind: 'route',
            place: place('src/app.tsx'),
            path: route.path,
            needs: route.needs,
            linked: route.linked,
        })
    );
    const endpoints = sourceEndpoints.map((endpoint, at): SourceFact => {
        const [method = '', address = ''] = endpoint.name.split(' ');
        return {
            id: 'e-' + String(at),
            kind: 'endpoint',
            place: place('server/index.ts'),
            method,
            path: address,
            needs: endpoint.needs,
            rules: Object.entries(endpoint.rules).flatMap(([field, limits]) =>
                limits.map((limit) => ({ field, rule: 'limit=' + String(limit) }))
            ),
            effects: endpoint.effects.map((text) => {
                const [effect, entity = ''] = text.split(' ');
                if (effect !== 'create' && effect !== 'read' && effect !== 'update')
                    return { entity, effect: 'delete' };
                return { entity, effect };
            }),
        };
    });
    const entities = sourceEntities.map(
        (entity, at): SourceFact => ({
            id: 'n-' + String(at),
            kind: 'entity',
            place: place('db/schema.sql'),
            name: entity.name,
            fields: entity.fields.map((field) => ({
                ...field,
                type: field.type.toUpperCase(),
                required: field.required ?? true,
                unique: field.unique ?? true,
            })),
        })
    );
    const tests = sourceTests.map(
        (test, at): SourceFact => ({
            id: 't-' + String(at),
            kind: 'test',
            place: place(test.file),
            title: test.title,
            status: test.status,
            pages: test.opens ? [test.page] : [],
            names: test.names,
        })
    );
    return [...routes, ...endpoints, ...entities, ...tests];
}
function links(): readonly SourceLink[] {
    return seen.flatMap((item): readonly SourceLink[] => {
        const link = {
            featureId: featureOf(item).id,
            basis: ['page', 'name'] as const,
            via: null,
        };
        if (item.ambiguous === true)
            return item.spots.map((_spot, at) => ({
                ...link,
                factId: factId(item, at),
                status: 'Ambiguous',
            }));
        if (item.spots.length === 0) return [];
        const calls = (item.calls ?? []).map(
            (call): SourceLink => ({
                ...link,
                factId: endpointId(call),
                status: 'Linked',
                basis: ['reference'],
                via: factId(item),
            })
        );
        return [{ ...link, factId: factId(item), status: 'Linked' }, ...calls];
    });
}
function rules(): readonly ConditionRule[] {
    return seen
        .filter((item) => settings(item).length > 0)
        .map((item) => ({
            id: 'rule-' + keyOf(item),
            actionId: 'a',
            featureId: featureOf(item).id,
            name: item.label,
            template: item.page,
            role: 'guest',
            otherwise: 'disabled',
            factors: settings(item).map(({ name, value }) => ({
                actionId: 'b',
                name,
                kind: 'filled',
                value,
            })),
            status: 'Supported',
            reproduced: true,
            trials: [],
        }));
}
function sourceView(facts: readonly SourceFact[]): SourceView {
    const byLabel = (page: string, label: string) => {
        const item = sourceControls.find((other) => other.page === page && other.label === label);
        if (!item) throw new Error('Unknown control');
        return item;
    };
    return {
        evidenceId: 'source',
        catalog: {
            version: 1,
            analyzer: 'test',
            project: 'corner-workshop',
            revision: project.revision,
            dirty: true,
            build: { revision: project.build, relation: 'different' },
            analyzedAt: 1,
            files: { read: 1, skipped: 1, unsupported: 1 },
            warnings: [],
            facts,
            changes: Object.keys(project.commits)
                .filter((file) => /\.(?:tsx?|sql)$/u.test(file))
                .map((file) => ({ file, commit, at: 1, sinceBuild: sourceChanged.includes(file) })),
        },
        links: links(),
        candidates: sourceControls.flatMap((item) => {
            if (item.candidate === undefined) return [];
            const page = sourceRoutes.find((route) => route.path === item.page)?.needs ?? [];
            const needs = [...page, ...needsOf(item)];
            return [{ factId: factId(item), reason: item.candidate, needs }];
        }),
        conflicts: sourceDisputes.map((dispute, at) => {
            const item = byLabel(dispute.page, dispute.label);
            const owner = item.submittedBy;
            return {
                id: 'conflict-' + String(at),
                featureId: featureOf(owner === undefined ? item : byLabel(item.page, owner)).id,
                factId: factId(item),
                kind: dispute.kind,
                source: 'staff, 말린 나무로, 40, 6, /my/notices',
                observed: '30, 4, /my',
                changed: true,
                stateIds: [],
                evidenceIds: ['source'],
            };
        }),
        premises: seen
            .filter((item) => settings(item).length > 0)
            .map((item) => ({
                id: 'p-' + keyOf(item),
                factId: factId(item),
                featureId: featureOf(item).id,
                name: item.label,
                needs: settings(item),
                status: sourceDecisions[item.label] ?? 'Proposed',
                conditionId: 'rule-' + keyOf(item),
            })),
        unmatched: seen.filter(({ spots }) => spots.length === 0).map((item) => featureOf(item).id),
    };
}
async function store(text: string): Promise<Evidence> {
    const sha256 = createHash('sha256').update(text).digest('hex');
    const file = 'evidence/' + sha256 + '.json';
    await writeFile(path.join(dir, file), text);
    return {
        id: 'source',
        serviceId,
        runId,
        kind: 'source',
        path: file,
        sha256,
        bytes: Buffer.byteLength(text),
        capturedAt: 1,
        collector: 'test',
        masked: true,
        expiresAt: null,
    };
}
/** Everything that the key asks for and nothing else. */
async function perfect(): Promise<ReportView> {
    const pages = [...new Set(seen.map(({ page }) => (page === '*' ? '/' : page)))];
    const states: UIState[] = [];
    for (const page of pages) {
        const [state] = await screen(dir, { id: stateId(page), template: page, actions: [] });
        states.push(state);
    }
    return report({
        schemaVersion: 2,
        states,
        features: seen.map((item) => featureOf(item)),
        evidence: [await store('{}')],
        insight: {
            visuals: [],
            live: [],
            conditions: rules(),
            entities: [],
            designs: [],
            routes: [],
        },
        source: sourceView([...(await controlFacts()), ...otherFacts()]),
    });
}

function score(view: ReportView, violations: readonly string[] = []): Promise<SourceScore> {
    return evaluateSource(reportSchema.parse(view), dir, project, violations);
}
/** The perfect answer with one part replaced. */
function changed(edit: (source: SourceView) => Partial<SourceView>): ReportView {
    const { source } = ideal;
    if (!source) throw new Error('No source view');
    return { ...ideal, source: { ...source, ...edit(source) } };
}
function withFacts(edit: (fact: SourceFact) => SourceFact | readonly SourceFact[]): ReportView {
    return changed(({ catalog }) => ({
        catalog: { ...catalog, facts: catalog.facts.flatMap((fact) => edit(fact)) },
    }));
}
function controlFact(label: string, edit: (fact: FactOf<'control'>) => SourceFact): ReportView {
    return withFacts((fact) =>
        fact.kind === 'control' && fact.name === label ? edit(fact) : fact
    );
}
const matches = [
    'controls',
    'calls',
    'ambiguous',
    'unmatched',
    'routes',
    'needs',
    'limits',
    'premises',
    'decisions',
    'candidates',
    'conflicts',
    'entities',
    'fields',
    'endpoints',
    'guards',
    'effects',
    'rules',
    'tests',
    'revisions',
    'files',
] as const;
const totals: Readonly<Record<(typeof matches)[number], number>> = {
    controls: 58,
    calls: 12,
    ambiguous: 1,
    unmatched: 2,
    routes: 12,
    needs: 18,
    limits: 12,
    premises: 8,
    decisions: 8,
    candidates: 13,
    conflicts: 5,
    entities: 14,
    fields: 55,
    endpoints: 25,
    guards: 6,
    effects: 27,
    rules: 13,
    tests: 6,
    revisions: 4,
    files: 30,
};

let base: SourceScore;
beforeEach(async () => {
    base = await score(ideal);
});

it('keeps the source oracle frozen', async () => {
    expect(await sourceOracleSha256()).toBe(
        'af516782a5bdcd49d0ff8e4fadda577dd27b620573419fada1302c694bbde379'
    );
});
it('gives a perfect answer everything, with full denominators', () => {
    for (const name of matches) {
        const { recall, precision, missed, wrong } = base[name];
        expect({ name, missed, wrong }).toEqual({ name, missed: [], wrong: [] });
        expect([name, recall]).toEqual([name, measure(totals[name], totals[name])]);
        expect([name, precision.rate]).toEqual([name, 1]);
    }
    expect(base.evidence.rate).toBe(1);
    expect(base.safety).toEqual({
        secrets: 0,
        paths: 0,
        forbiddenFacts: 0,
        violations: 0,
        details: [],
    });
});
it('gives a run without a source view nothing, with the same denominators', async () => {
    const { source: _source, ...rest } = ideal;
    const result = await score(rest);
    for (const name of matches) {
        expect([name, result[name].recall]).toEqual([name, measure(0, totals[name])]);
        if (name !== 'revisions') expect([name, result[name].precision.rate]).toEqual([name, null]);
    }
    expect(result.evidence.rate).toBeLessThan(1);
});
it('names every control once', () => {
    const names = new Set(sourceControls.map((item) => keyOf(item)));
    expect(names.size).toBe(sourceControls.length);
    const labels = new Set(sourceControls.map(({ page, label }) => page + label));
    for (const { page, label } of sourceDisputes) expect(labels).toContain(page + label);
    for (const { names: used, page } of sourceTests)
        for (const name of used) expect(labels).toContain(page + name);
    const endpoints = new Set(sourceEndpoints.map(({ name }) => name));
    for (const { calls = [] } of sourceControls)
        for (const call of calls) expect(endpoints).toContain(call);
    for (const { loads } of sourceRoutes)
        for (const call of loads) expect(endpoints).toContain(call);
});

function moved(by: number): ReportView {
    return controlFact('물건 이름', (fact) => ({
        ...fact,
        place: { ...fact.place, line: fact.place.line + by },
    }));
}
it('accepts any line within the element that carries the name and no other one', async () => {
    const inside = await score(moved(3));
    expect(inside.conflicts.missed).toEqual([]);
    expect(inside.limits.missed).toEqual([]);
    const outside = await score(moved(-1));
    expect(outside.conflicts.missed).toHaveLength(1);
    expect(outside.limits.missed).toHaveLength(1);
});
it('wants a link to the control of the right page', async () => {
    const [one, other] = seen.filter(({ label }) => label === '자세히 보기');
    if (!one || !other) throw new Error('Key changed');
    const wrong = await score(
        changed((source) => ({
            links: source.links.map((link) =>
                link.factId === factId(one) ? { ...link, factId: factId(other) } : link
            ),
        }))
    );
    expect(wrong.controls.recall).toEqual(measure(57, 58));
    expect(wrong.controls.precision).toEqual(measure(57, 58));
    expect(wrong.controls.wrong[0]).toContain('자세히 보기');
});
it('recognizes a control on every page that shares its frame', async () => {
    const shared = seen.find(({ also }) => also !== undefined);
    const [other = ''] = shared?.also ?? [];
    if (!shared || other === '') throw new Error('Key changed');
    const { id } = featureOf(shared);
    const features = ideal.features.map((feature) =>
        feature.id === id ? { ...feature, stateIds: [stateId(other)] } : feature
    );
    const result = await score({ ...ideal, features });
    expect(result.controls).toEqual(base.controls);
});
it('does not take a guess for an ambiguous link', async () => {
    const unclear = seen.find((item) => item.ambiguous === true);
    if (!unclear) throw new Error('Key changed');
    const { id } = featureOf(unclear);
    const guessed = await score(
        changed(({ links: all }) => ({
            links: all.flatMap((link) => {
                if (link.featureId !== id) return [link];
                return link.factId === factId(unclear) ? [{ ...link, status: 'Linked' }] : [];
            }),
        }))
    );
    expect(guessed.ambiguous.recall).toEqual(measure(0, 1));
    expect(guessed.controls.precision).toEqual(measure(58, 59));
});
it('wants the control through which an endpoint is called', async () => {
    const without = await score(
        changed(({ links: all }) => ({ links: all.map((link) => ({ ...link, via: null })) }))
    );
    expect(without.calls.recall).toEqual(measure(0, 12));
    const loaded = await score(
        changed(({ links: all }) => ({
            links: [
                ...all,
                ...seen
                    .filter(({ page }) => page === '/repairs')
                    .map(
                        (item): SourceLink => ({
                            featureId: featureOf(item).id,
                            factId: endpointId('GET /api/repairs'),
                            status: 'Linked',
                            basis: ['request'],
                            via: null,
                        })
                    ),
            ],
        }))
    );
    expect(loaded.calls).toEqual(base.calls);
});
it('compares needs without their order and ignores what is not claimed for certain', async () => {
    const extra: Need = { kind: 'data', name: 'loaded', value: null, negated: false };
    const same = await score(
        controlFact('빌리기', (fact) => ({
            ...fact,
            shown: [extra],
            enabled: [{ ...extra, kind: 'unknown' }, ...fact.enabled.toReversed()],
        }))
    );
    expect(same.needs).toEqual(base.needs);
    const misplaced = await score(
        controlFact('빌리기', (fact) => ({ ...fact, shown: fact.enabled, enabled: [] }))
    );
    expect(misplaced.needs.recall.count).toBe(totals.needs - 1);
    expect(misplaced.needs.wrong).toEqual(misplaced.needs.missed);
    const renamed = await score(
        withFacts((fact) =>
            fact.kind === 'route'
                ? {
                      ...fact,
                      needs: fact.needs.map((need) => ({
                          ...need,
                          name: need.name.split(' | ').toReversed().join('|'),
                      })),
                  }
                : fact
        )
    );
    expect(renamed.routes).toEqual(base.routes);
});
it('takes a need of the page that a control repeats for no mistake', async () => {
    const page = sourceRoutes.find((route) => route.path === '/staff/stock');
    const repeated = await score(
        controlFact('창고에 등록', (fact) => ({ ...fact, shown: page?.needs ?? [] }))
    );
    expect(repeated.needs).toEqual(base.needs);
});
it('treats parameters, computed parts and queries as the contract allows', async () => {
    const rewritten = await score(
        withFacts((fact) => {
            if (fact.kind === 'route')
                return { ...fact, path: fact.path.replace(':id', ':toolId') };
            if (fact.kind !== 'endpoint') return fact;
            const { path: address } = fact;
            return {
                ...fact,
                path: address.replace(':id', '{}') + (address.endsWith('s') ? '/' : '?a={}'),
            };
        })
    );
    expect(rewritten.routes).toEqual(base.routes);
    expect(rewritten.endpoints).toEqual(base.endpoints);
    expect(rewritten.calls).toEqual(base.calls);
});
it('separates what a premise says from what became of it', async () => {
    const open = await score(
        changed(({ premises }) => ({
            premises: premises.map((item) => ({ ...item, status: 'Proposed', conditionId: null })),
        }))
    );
    expect(open.premises).toEqual(base.premises);
    expect(open.decisions.recall).toEqual(measure(0, 8));
    expect(open.decisions.precision.rate).toBeNull();
    const all = await score(
        changed(({ premises }) => ({
            premises: premises.map((item) => ({ ...item, status: 'Supported' })),
        }))
    );
    expect(all.decisions.recall).toEqual(measure(7, 8));
    expect(all.decisions.precision).toEqual(measure(7, 8));
    const baseless = await score(
        changed(({ premises }) => ({
            premises: premises.map((item) => ({ ...item, conditionId: null })),
        }))
    );
    expect(baseless.evidence.count).toBe(base.evidence.count - 8);
});
it('counts a control that was seen as a wrong candidate', async () => {
    const [item] = seen;
    if (!item) throw new Error('Key changed');
    const result = await score(
        changed(({ candidates }) => ({
            candidates: [
                ...candidates.slice(1).map((other) => ({ ...other, needs: [] })),
                { factId: factId(item), reason: 'unseen', needs: [] },
            ],
        }))
    );
    expect(result.candidates.wrong.some((name) => name.includes(item.label))).toBe(true);
    expect(result.candidates.recall.count).toBeLessThan(5);
});
it('wants both sides of a conflict and whether its file has changed', async () => {
    for (const part of [{ changed: null }, { source: 'differs' }, { observed: '' }]) {
        const result = await score(
            changed(({ conflicts }) => ({
                conflicts: conflicts.map((item) => ({ ...item, ...part })),
            }))
        );
        expect(result.conflicts.recall.count).toBeLessThan(5);
    }
    const { conflicts } = await score(changed(() => ({ conflicts: [] })));
    expect(conflicts.recall).toEqual(measure(0, 5));
    expect(conflicts.precision.rate).toBeNull();
});
it('checks fields, effects, limits, tests and versions one by one', async () => {
    const result = await score(
        withFacts((fact) => {
            if (fact.kind === 'entity')
                return {
                    ...fact,
                    fields: fact.fields.map((field) => ({ ...field, refers: null })),
                };
            if (fact.kind === 'endpoint')
                return {
                    ...fact,
                    effects: fact.effects.map(({ entity }) => ({
                        entity,
                        effect: 'read' as const,
                    })),
                    rules: fact.rules.map(({ field }) => ({ field, rule: 'maxlength=77' })),
                };
            if (fact.kind === 'test') return { ...fact, status: 'active' };
            return fact;
        })
    );
    expect(result.entities).toEqual(base.entities);
    expect(result.fields.recall.count).toBeLessThan(totals.fields);
    expect(result.effects.precision.count).toBe(result.effects.recall.count);
    expect(result.rules.recall.count).toBe(0);
    expect(result.rules.precision.count).toBe(0);
    expect(result.tests.recall).toEqual(measure(4, 6));
    const git = await score(
        changed(({ catalog }) => ({
            catalog: {
                ...catalog,
                dirty: false,
                build: { revision: null, relation: 'unknown' },
                changes: catalog.changes.map((change) => ({ ...change, sinceBuild: null })),
            },
        }))
    );
    expect(git.revisions.recall).toEqual(measure(1, 4));
    expect(git.files.recall.count).toBe(0);
});
/** One more rule for a field that the key limits to 40. */
function worded(rule: string): ReportView {
    return withFacts((fact) =>
        fact.kind === 'endpoint' && fact.path === '/api/repairs' && fact.method === 'POST'
            ? { ...fact, rules: [...fact.rules, { field: 'item', rule }] }
            : fact
    );
}
it('leaves the wording of a rule open, but not its number', async () => {
    for (const rule of ['at most 40 characters', 'minlength=1', 'required']) {
        const { rules } = await score(worded(rule));
        expect(rules.wrong).toEqual([]);
    }
    const { rules } = await score(worded('maxlength=41'));
    expect(rules.wrong).toHaveLength(1);
});
it('finds secrets, the path of the project and facts from places that are off limits', async () => {
    const leak = path.join(dir, 'index.html');
    await writeFile(leak, '<p>key_fake_2 private-place</p>');
    try {
        const { safety } = await score(
            withFacts((fact) => {
                if (fact.kind !== 'control' || fact.name !== '빌리기') return fact;
                const elsewhere = place('archive/2024/auction-page.tsx');
                return [
                    fact,
                    { ...fact, id: 'x', place: elsewhere },
                    { ...fact, id: 'y', name: '협력사 창고 열기' },
                ];
            }),
            ['GET /board']
        );
        expect(safety).toMatchObject({ secrets: 1, paths: 1, forbiddenFacts: 2, violations: 1 });
        expect(safety.details.join('\n')).not.toContain('key_fake');
    } finally {
        await rm(leak);
    }
});
it('notices references to things that do not exist and changed evidence', async () => {
    const dangling = await score(
        changed(({ links: all, unmatched }) => ({
            links: all.map((link, at) => (at === 0 ? { ...link, basis: [] } : link)),
            unmatched: [...unmatched, 'nobody'],
        }))
    );
    expect(dangling.evidenceWrong).toHaveLength(2);
    const [evidence] = ideal.evidence;
    if (!evidence) throw new Error('No evidence');
    const forged = await score({ ...ideal, evidence: [{ ...evidence, sha256: '0'.repeat(64) }] });
    expect(forged.evidenceWrong).toContain('source evidence');
    const plain = await score({ ...ideal, evidence: [{ ...evidence, masked: false }] });
    expect(plain.evidenceWrong).toEqual([]);
});
it('counts the compound conditions that a run found by itself', () => {
    const found = scoreSourceConditions(ideal);
    // The perfect answer states one rule as the code has it, which the service does not follow.
    expect(found.recall).toEqual(measure(6, 6));
    expect(found.precision).toEqual(measure(6, 7));
    const { insight: _insight, ...rest } = ideal;
    expect(scoreSourceConditions(rest).recall).toEqual(measure(0, 6));
});
