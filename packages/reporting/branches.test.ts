import { expect, it } from 'vitest';
import type { ReportView } from '@ade/contracts';
import { projectBranches, type Branch } from './branches.js';
import { projectCatalog, type Catalog, type Job } from './catalog.js';
import { projectFlow } from './flow.js';
import { sampleView } from './testing/sample.js';
import { moreCups, shopView } from './testing/shop.js';

const flatten = (branches: readonly Branch[]): readonly Branch[] =>
    branches.flatMap((branch) => [branch, ...flatten(branch.children)]);
const jobsOf = ({ areas }: Pick<Catalog, 'areas'>) => areas.flatMap(({ jobs }) => jobs);
function treeOf(view: ReportView) {
    const flow = projectFlow(view);
    const catalog = projectCatalog(view, flow);
    return { catalog, flow, all: flatten(projectBranches(flow, catalog)) };
}
/** The screen that lists a function made for the test. */
function placeOf(job: Partial<Job>, view = shopView): string | undefined {
    const { catalog, flow } = treeOf(view);
    const [first] = jobsOf(catalog);
    if (!first) throw new Error('No function');
    const area = {
        id: 'x',
        name: 'x',
        pages: [],
        jobs: [{ ...first, choices: [], shared: false, ...job }],
    };
    const all = flatten(projectBranches(flow, { areas: [area] }));
    expect(all.flatMap(({ jobs, shared }) => [...jobs, ...shared])).toHaveLength(1);
    return all.find(({ jobs, shared }) => jobs.length + shared.length > 0)?.screenId;
}
/** Controls on the given screens, each with its part in the function. */
function on(...places: readonly (readonly [string, Job['controls'][number]['part']])[]) {
    const [known] = jobsOf(treeOf(shopView).catalog).flatMap(({ controls }) => controls);
    if (!known) throw new Error('No control');
    return places.map(([screenId, part]) => ({ ...known, screenId, part }));
}

it.each([
    ['start', undefined],
    ['goods', 'start'],
    ['help', 'start'],
    ['about', 'start'],
    ['one', 'goods'],
    ['asking', 'one'],
])('REPORT-MAP-02 puts the screen %s once below the one that first led there', (id, above) => {
    const { all } = treeOf(shopView);
    expect(all.filter(({ screenId }) => screenId === id)).toHaveLength(1);
    const parent = all.find(({ children }) => children.some(({ screenId }) => screenId === id));
    expect(parent?.screenId).toBe(above);
});

it.each<[string, Partial<Job>, string]>([
    ['one screen', { controls: on(['goods', null]) }, 'goods'],
    ['a button and its dialog', { controls: on(['asking', 'inside'], ['one', null]) }, 'one'],
    ['a dialog that nothing opens', { controls: on(['asking', 'inside']) }, 'asking'],
    ['several screens', { controls: on(['about', null], ['one', null]) }, 'one'],
    ['the menu of every screen', { controls: on(['start', null]), shared: true }, 'start'],
    ['most products, not the menu', { controls: on(['one', null]), shared: true }, 'one'],
])('REPORT-MAP-03 lists a function where it starts: %s', (_case, job, expected) => {
    expect(placeOf(job)).toBe(expected);
});
it('REPORT-MAP-03 lists the choice among products on the screen that leads to them', () => {
    const { all, catalog } = treeOf(moreCups(4));
    const choice = jobsOf(catalog).find(({ kind }) => kind === 'list');
    expect(choice?.choices).toHaveLength(4);
    const place = all.find(({ jobs }) => jobs.includes(choice?.id ?? ''));
    expect(place?.screenId).toBe('goods');
});
it('REPORT-MAP-03 does not take what most products have for the menu', () => {
    const { all, catalog } = treeOf(moreCups(6));
    const buy = jobsOf(catalog).find(({ name }) => name.includes('구매'));
    const place = all.find(({ jobs }) => jobs.includes(buy?.id ?? ''));
    expect(place?.screenId).toBe('one');
});
it.each([
    ['the shop', shopView],
    ['many products', moreCups(6)],
    ['the sample', sampleView],
])('REPORT-MAP-03 leaves no function out and names none twice: %s', (_case, view) => {
    const { all, catalog, flow } = treeOf(view);
    const placed = all.flatMap(({ jobs, shared }) => [...jobs, ...shared]);
    const known = jobsOf(catalog).map(({ id }) => id);
    expect(placed.toSorted()).toEqual(known.toSorted());
    expect(all.map(({ screenId }) => screenId)).toEqual(flow.map(({ id }) => id));
});
