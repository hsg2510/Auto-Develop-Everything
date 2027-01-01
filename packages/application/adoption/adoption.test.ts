import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentRun, OriginState, ProjectConfig } from '@ade/contracts';
import { projectRunSchema } from '@ade/contracts';
import type { ModuleFiles, ValidationReceipt } from '@ade/ports';
import { Adoption, type AdoptionDependencies } from './index.js';

const place = { project: '/app' };
const url = 'http://127.0.0.1:3000/#token=once';
const files = (text: string, ...names: readonly string[]): ModuleFiles =>
    new Map([
        ['agent.json', '{}'],
        ...(names.length > 0 ? names : ['a']).map((name) => [`checks/${name}.mjs`, text] as const),
    ]);
const idOf = (given: ModuleFiles) =>
    createHash('sha256')
        .update(JSON.stringify([...given].toSorted()))
        .digest('hex')
        .slice(0, 24);

const unused = () => Promise.reject(new Error('unused'));
/** The three copies of the checks in memory. */
class World {
    originals: ModuleFiles | undefined;
    draft: ModuleFiles | 'unreadable' | undefined;
    registered: ModuleFiles | undefined;
    record: OriginState = { version: 1, base: null, known: [] };
    config: ProjectConfig = { ade: { version: '0.7.0', sha256: 'a'.repeat(64) } };
    accepts = true;
    readonly log: string[] = [];
    readonly asides: unknown[] = [];
    readonly backups: [string, ModuleFiles][] = [];
    readonly adoption = new Adoption(this.#deps());

    #deps(): AdoptionDependencies {
        return {
            archives: {
                inspect: unused,
                fetch: unused,
                locate: unused,
                install: unused,
                state: unused,
                generated: () => true,
            },
            settings: {
                isShared: unused,
                config: () => Promise.resolve(this.config),
                text: () => Promise.resolve(''),
                write: unused,
                show: () => Promise.resolve([]),
            },
            originals: {
                read: () => Promise.resolve(this.originals),
                hidden: () => Promise.resolve([]),
                readAgent: unused,
                write: (_project, given) => {
                    this.originals = given;
                    return Promise.resolve();
                },
            },
            records: {
                identify: idOf,
                origin: () => Promise.resolve(this.record),
                remember: (_place, state) => {
                    this.record = state;
                    return Promise.resolve();
                },
                draft: () => Promise.resolve(this.draft),
                registered: () => Promise.resolve(this.registered),
                replaceDraft: (_place, given) => {
                    this.draft = given;
                    return Promise.resolve();
                },
                setAside: () => {
                    this.asides.push(this.draft);
                    this.draft = undefined;
                    return Promise.resolve('/backups/draft');
                },
                backUp: (_place, label, given) => {
                    this.backups.push([label, given]);
                    return Promise.resolve('/backups/' + label);
                },
            },
            apps: {
                start: () => {
                    this.log.push('start');
                    const stop = () => {
                        this.log.push('stop');
                        return Promise.resolve();
                    };
                    return Promise.resolve({ url, stop });
                },
            },
            workshop: {
                enroll: (visit, given) => {
                    this.log.push('enroll ' + visit.url);
                    if (this.accepts) this.registered = given;
                    const registered = this.accepts ? idOf(given) : null;
                    return Promise.resolve({ registered } as ValidationReceipt);
                },
                run: (request: AgentRun) => {
                    this.log.push('run ' + request.url);
                    return Promise.resolve({ report: {} as never, files: [] });
                },
            },
        };
    }
}
let world: World;
beforeEach(() => {
    world = new World();
});
const qa = (request?: object) =>
    world.adoption.qa(projectRunSchema.parse({ project: '/app', ...(request ?? { url }) }));

describe('restoring', () => {
    it('ADE-PROJECT-12 follows the originals until somebody edits the draft', async () => {
        world.originals = files('1');
        expect(await world.adoption.restore(place)).toMatchObject({ draft: 'restore' });
        expect(world.draft).toEqual(files('1'));
        expect(await world.adoption.restore(place)).toMatchObject({ draft: 'same' });
        world.originals = files('2');
        expect(await world.adoption.restore(place)).toMatchObject({ draft: 'restore' });
        expect(world.draft).toEqual(files('2'));
        world.draft = files('mine');
        world.originals = files('3');
        expect(await world.adoption.restore(place)).toMatchObject({ draft: 'keep', backup: null });
        expect(world.draft).toEqual(files('mine'));
        expect(world.backups).toEqual([]);
    });
    it('ADE-PROJECT-12 replaces an edited draft only on request and keeps a copy', async () => {
        world.originals = files('1');
        world.draft = files('mine');
        const result = await world.adoption.restore(place, true);
        expect(result).toMatchObject({ draft: 'restore', backup: '/backups/draft' });
        expect(world.asides).toEqual([files('mine')]);
        expect(world.draft).toEqual(files('1'));
    });
    it('ADE-PROJECT-12 keeps a draft that cannot be read and runs the originals', async () => {
        world.originals = files('1');
        world.draft = 'unreadable';
        expect(await world.adoption.state(place)).toMatchObject({ draft: 'keep' });
        expect(await qa()).toMatchObject({ restored: { draft: 'keep' } });
        expect(world.draft).toBe('unreadable');
        expect(await world.adoption.restore(place, true)).toMatchObject({
            backup: '/backups/draft',
        });
        expect(world.asides).toEqual(['unreadable']);
        expect(world.draft).toEqual(files('1'));
    });
    it('ADE-PROJECT-12 changes nothing without originals', async () => {
        world.draft = files('mine');
        const { record } = world;
        expect(await world.adoption.restore(place, true)).toMatchObject({ draft: 'none' });
        expect(world.draft).toEqual(files('mine'));
        expect(world.record).toBe(record);
    });
});

describe('saving', () => {
    beforeEach(async () => {
        world.originals = files('1', 'a', 'b');
        await world.adoption.restore(place);
        world.draft = files('2');
    });
    it('ADE-PROJECT-13 saves nothing that was not registered', async () => {
        await expect(world.adoption.save(place)).rejects.toThrow('QA agent missing');
        expect(world.originals).toEqual(files('1', 'a', 'b'));
    });
    it('ADE-PROJECT-13 saves registered checks once and may go on from there', async () => {
        world.registered = files('2');
        expect(await world.adoption.save(place)).toMatchObject({ changed: true });
        expect(world.originals).toEqual(files('2'));
        expect(world.backups).toEqual([['originals', files('1', 'a', 'b')]]);
        expect(await world.adoption.save(place)).toMatchObject({ changed: false, backup: null });
        world.registered = files('3');
        expect(await world.adoption.save(place)).toMatchObject({ changed: true });
    });
    it('ADE-PROJECT-13 does not undo what came in through Git', async () => {
        world.registered = files('2');
        world.originals = files('theirs');
        await world.adoption.restore(place);
        await expect(world.adoption.save(place)).rejects.toThrow('QA originals changed');
        expect(world.originals).toEqual(files('theirs'));
        expect(await world.adoption.save(place, true)).toMatchObject({
            backup: '/backups/originals',
        });
        expect(world.originals).toEqual(files('2'));
    });
});

describe('saving after a pull', () => {
    it('ADE-PROJECT-13 does not put checks back that Git has replaced since', async () => {
        world.originals = files('1');
        await qa();
        world.originals = files('2', 'a', 'b');
        expect(await world.adoption.restore(place)).toMatchObject({ registered: 'outdated' });
        await expect(world.adoption.save(place)).rejects.toThrow('QA registration outdated');
        expect(world.originals).toEqual(files('2', 'a', 'b'));
        expect(world.backups).toEqual([]);
        expect(await world.adoption.save(place, true)).toMatchObject({ changed: true });
        expect(world.backups).toEqual([['originals', files('2', 'a', 'b')]]);
    });
});

describe('running the originals', () => {
    it('ADE-PROJECT-14 registers them once and then only runs them', async () => {
        world.originals = files('1');
        expect(await qa()).toMatchObject({ enrolled: { registered: idOf(files('1')) } });
        expect(await qa()).toMatchObject({ enrolled: null });
        expect(world.log).toEqual(['enroll ' + url, 'run ' + url, 'run ' + url]);
        world.originals = files('2');
        await qa();
        expect(world.registered).toEqual(files('2'));
    });
    it('ADE-PROJECT-14 does not run checks that could not be registered', async () => {
        world.originals = files('1');
        await qa();
        world.originals = files('2');
        world.accepts = false;
        world.log.length = 0;
        expect(await qa()).toMatchObject({ enrolled: { registered: null }, run: null });
        expect(world.log).toEqual(['enroll ' + url]);
        expect(world.registered).toEqual(files('1'));
    });
    it('ADE-PROJECT-14 needs originals with checks', async () => {
        await expect(qa()).rejects.toThrow('QA originals missing');
        world.originals = new Map([['agent.json', '{}']]);
        await expect(qa()).rejects.toThrow('QA originals missing');
    });
    it('ADE-PROJECT-15 does not replace registered checks that Git does not have', async () => {
        world.originals = files('1');
        await qa();
        world.registered = files('mine');
        world.log.length = 0;
        await expect(qa()).rejects.toThrow('QA registration not saved');
        expect(world.log).toEqual([]);
        expect(world.registered).toEqual(files('mine'));
    });
    it('ADE-PROJECT-15 runs the originals beside an unfinished draft', async () => {
        world.originals = files('1');
        world.draft = files('mine');
        expect(await qa()).toMatchObject({ restored: { draft: 'keep' } });
        expect(world.registered).toEqual(files('1'));
        expect(world.draft).toEqual(files('mine'));
    });
    it('ADE-PROJECT-16 starts the command of the project and always ends it', async () => {
        world.originals = files('1');
        await expect(qa({})).rejects.toThrow('Project app not set');
        world.config = { ...world.config, app: { command: ['x'], timeoutMs: 1000 } };
        await qa({});
        expect(world.log).toEqual(['start', 'enroll ' + url, 'run ' + url, 'stop']);
        world.log.length = 0;
        world.originals = files('2');
        world.accepts = false;
        await qa({});
        expect(world.log).toEqual(['start', 'enroll ' + url, 'stop']);
    });
});
