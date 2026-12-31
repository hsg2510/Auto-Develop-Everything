import { createHash } from 'node:crypto';
import type {
    AgentDraft,
    AgentManifest,
    AgentPlace,
    AgentReport,
    AgentVisit,
    CheckCard,
    CheckFault,
    CheckProblem,
    Json,
    Registration,
    SeenElement,
    Spec,
    TestCase,
    Violation,
} from '@ade/contracts';
import {
    agentPlaceSchema,
    agentRunSchema,
    agentVisitSchema,
    checkCardSchema,
} from '@ade/contracts';
import type {
    AgentBrief,
    AgentEvent,
    AgentFolders,
    AgentStorePort,
    AuthorTask,
    CheckAnswer,
    CheckHands,
    CheckHostPort,
    InspectingBrowserPort,
    QaVisit,
    SealedAgent,
    SourceExcerpt,
    ValidationReceipt,
} from '@ade/ports';
import { AgentWorkshop } from '../index.js';

export const TOKEN = 'one-time-value';
export const url = `http://127.0.0.1:3000/#token=${TOKEN}`;
const digest = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);

/** What stands behind the text of a module. The text itself is never executed here. */
export interface Behaviour {
    readonly card: CheckCard;
    readonly observe: (hands: CheckHands) => Promise<Json>;
    readonly judge: (seen: Json) => readonly Violation[];
}
export function itemsIn(seen: Json): readonly Json[] {
    const items =
        typeof seen === 'object' && seen !== null && 'items' in seen ? seen['items'] : null;
    return Array.isArray(items) ? items : [];
}
/** Looks for the entry ‘Milk’ in the list, for every criterion that it covers. */
export function watching(id: string, covers: readonly string[], patch: object = {}): Behaviour {
    const card = checkCardSchema.parse({
        id,
        title: 'The entry is shown',
        covers,
        risk: 'People miss entries that they have added',
        start: '/todos',
        evidence: covers.map((criterion) => ({ criterion, quote: 'The entry is in the list' })),
        reads: ['src/todos.ts'],
        accepts: [{ name: 'shown', seen: { items: ['Milk'] } }],
        rejects: covers.map((breaks) => ({ name: 'no ' + breaks, breaks, seen: { items: ['x'] } })),
        faults: covers.map((breaks) => ({
            kind: 'page',
            name: 'hidden ' + breaks,
            breaks,
            css: 'li',
            change: { to: 'removed' },
        })),
        ...patch,
    });
    return {
        card,
        async observe(hands) {
            const query = { css: 'li', atLeast: 0 };
            const found = await hands.use({ kind: 'see', query });
            const elements = Array.isArray(found) ? found : [];
            await hands.use({ kind: 'page' });
            return {
                items: elements.map((element) =>
                    typeof element === 'object' && element !== null && 'text' in element
                        ? (element['text'] ?? null)
                        : null
                ),
            };
        },
        judge: (seen) =>
            itemsIn(seen).includes('Milk')
                ? []
                : covers.map((criterion) => ({
                      criterion,
                      expected: 'Milk',
                      actual: JSON.stringify(itemsIn(seen)),
                  })),
    };
}

export function specOf(id: string, criteria: readonly string[], patch: Partial<Spec> = {}): Spec {
    return {
        id,
        title: 'Feature ' + id,
        file: `docs/specs/${id.toLowerCase()}.md`,
        status: 'ready',
        route: '/todos',
        roles: ['guest'],
        code: ['src/todos.ts'],
        purpose: 'People keep their entries',
        exclusions: [],
        preconditions: [],
        fields: [],
        probes: [],
        unknowns: [],
        codeDigest: 'c'.repeat(24),
        criteria: criteria.map((criterion) => ({
            id: criterion,
            title: 'An entry is shown',
            given: [],
            when: ['Open the page'],
            expected: ['The entry is in the list'],
            check: 'unit',
            risk: 'high',
            byCase: false,
            line: 1,
        })),
        ...patch,
    };
}

function shownAs(text: string): SeenElement {
    return {
        tag: 'li',
        type: null,
        text,
        value: null,
        option: null,
        checked: null,
        disabled: false,
        attributes: {},
    };
}
class MemoryStore implements AgentStorePort {
    draft = new Map<string, string>();
    manifest: AgentManifest = { version: 1, excluded: [], defects: [] };
    registration: Registration | undefined;
    readonly versions = new Map<string, readonly [Map<string, string>, AgentManifest]>();
    readonly reports: AgentReport[] = [];
    readonly briefs: AgentBrief[] = [];
    readonly captures: string[] = [];
    readonly rejected: string[] = [];
    readonly #folders: AgentFolders = { root: '/a', draft: '/a/draft', brief: '/a/brief.md' };
    locate(): Promise<AgentFolders> {
        return Promise.resolve(this.#folders);
    }
    prepare(_place: object, brief: AgentBrief): Promise<AgentFolders> {
        this.briefs.push(brief);
        return this.locate();
    }
    current(): Promise<Registration | undefined> {
        return Promise.resolve(this.registration);
    }
    open(_place: object, { id }: Registration): Promise<SealedAgent> {
        return Promise.resolve(this.#sealed(id));
    }
    seal(): Promise<SealedAgent> {
        const id = digest(JSON.stringify([[...this.draft].toSorted(), this.manifest]));
        this.versions.set(id, [new Map(this.draft), this.manifest]);
        return Promise.resolve(this.#sealed(id));
    }
    register(_place: object, registration: Registration): Promise<void> {
        this.registration = registration;
        return Promise.resolve();
    }
    read(): Promise<ReadonlyMap<string, string>> {
        return Promise.resolve(new Map(this.draft));
    }
    write(
        _place: object,
        files: ReadonlyMap<string, string>,
        manifest: AgentManifest
    ): Promise<void> {
        for (const [name, text] of files) this.draft.set(name, text);
        this.manifest = manifest;
        return Promise.resolve();
    }
    reject(_place: object, names: readonly string[]): Promise<void> {
        for (const name of names) if (this.draft.delete(name)) this.rejected.push(name);
        return Promise.resolve();
    }
    capture(_place: object, _run: string, name: string): Promise<string> {
        this.captures.push(name);
        return Promise.resolve(name + '.png');
    }
    publish(_place: object, report: AgentReport): Promise<readonly string[]> {
        this.reports.push(report);
        return Promise.resolve(['/a/runs/report.json']);
    }
    #sealed(id: string): SealedAgent {
        const [files, manifest] = this.versions.get(id) ?? [
            new Map<string, string>(),
            this.manifest,
        ];
        const shared = [...files].filter(([name]) => name.startsWith('lib/'));
        const checks = [...files].filter(([name]) => name.startsWith('checks/'));
        const modules = checks.map(([name, text]): [string, string] => [
            name.slice('checks/'.length, -'.mjs'.length),
            digest(JSON.stringify([shared, text])),
        ]);
        return { id, folder: id, manifest, modules: new Map(modules) };
    }
}

/** A list of entries in memory, its documents, and an agent that watches it. */
export class World implements CheckHostPort {
    specs: Spec[] = [specOf('TODO', ['TODO-01'])];
    tests: TestCase[] = [];
    readonly files = new Map<string, Omit<SourceExcerpt, 'file'>>([
        ['src/todos.ts', { digest: 'b'.repeat(24), text: 'The entry is in the list', test: false }],
    ]);
    readonly store = new MemoryStore();
    readonly behaviours = new Map<string, Behaviour>();
    readonly visits: QaVisit[] = [];
    readonly events: AgentEvent[] = [];
    readonly tasks: AuthorTask[] = [];
    /** Answers of the author, one for each time it is asked. The last one is repeated. */
    answers: ((task: AuthorTask) => AgentDraft)[] = [];
    /** What the list shows in a visit. The number counts from one. */
    shows: (visit: number) => readonly string[] = () => ['Milk'];
    /** Whether a fault reaches the page. */
    breakable = true;
    /** The check cannot be carried out while a fault is in place. */
    crashes = false;
    readonly workshop = new AgentWorkshop({
        project: {
            load: () =>
                Promise.resolve({
                    specs: this.specs,
                    tests: this.tests,
                    bugs: [],
                    problems: [],
                    warnings: [],
                    ledger: { version: 1, entries: [] },
                }),
        },
        sources: {
            read: (_project, paths) =>
                Promise.resolve(
                    [...this.files]
                        .filter(([file]) => paths.includes(file))
                        .map(([file, rest]) => ({ file, ...rest }))
                ),
            tests: () => Promise.resolve([]),
            facts: () => Promise.resolve([]),
        },
        store: this.store,
        host: this,
        browser: () => this.#browser(),
        author: {
            write: async (task) => {
                this.tasks.push(task);
                const answer = this.answers[this.tasks.length - 1] ?? this.answers.at(-1);
                if (!answer) throw new Error('No author here');
                await Promise.resolve();
                return answer(task);
            },
        },
        guard: { check: () => Promise.resolve() },
        clock: { now: () => 1000 },
        observe: (event) => this.events.push(event),
    });

    /** Gives a text for a behaviour that can stand in a module. */
    module(behaviour: Behaviour, version = '1'): string {
        const text = `${behaviour.card.id} ${behaviour.card.covers.join(' ')} ${version}`;
        this.behaviours.set(text, behaviour);
        return text;
    }
    draft(...all: readonly Behaviour[]): void {
        this.store.draft = new Map(
            all.map((item) => [`checks/${item.card.id}.mjs`, this.module(item)])
        );
    }
    place(): AgentPlace {
        return agentPlaceSchema.parse({ project: '/app' });
    }
    visit(patch: object = {}): AgentVisit {
        return agentVisitSchema.parse({ project: '/app', url, ...patch });
    }
    validate(): Promise<ValidationReceipt> {
        return this.workshop.validate(this.visit());
    }
    async run(patch: object = {}): Promise<AgentReport> {
        const request = agentRunSchema.parse({ project: '/app', url, ...patch });
        const { report } = await this.workshop.run(request);
        return report;
    }

    ready(): Promise<void> {
        return Promise.resolve();
    }
    describe(folder: string): ReturnType<CheckHostPort['describe']> {
        const cards: CheckCard[] = [];
        const problems: CheckProblem[] = [];
        for (const [name, text] of this.store.versions.get(folder)?.[0] ?? []) {
            const check = /^checks\/(.+)\.mjs$/u.exec(name)?.[1];
            if (check === undefined) continue;
            const known = this.behaviours.get(text);
            if (known) cards.push(known.card);
            else problems.push({ check, message: 'SyntaxError' });
        }
        return Promise.resolve({ cards, problems });
    }
    async observe(folder: string, check: string, hands: CheckHands): Promise<CheckAnswer<Json>> {
        try {
            return { status: 'done', value: await this.#behaviour(folder, check).observe(hands) };
        } catch (error) {
            return { status: 'failed', reason: String(error) };
        }
    }
    judge(folder: string, check: string, seen: Json): Promise<CheckAnswer<readonly Violation[]>> {
        const value = this.#behaviour(folder, check).judge(seen);
        return Promise.resolve({ status: 'done', value });
    }

    #behaviour(folder: string, check: string): Behaviour {
        const text = this.store.versions.get(folder)?.[0].get(`checks/${check}.mjs`) ?? '';
        const found = this.behaviours.get(text);
        if (!found) throw new Error('No such check');
        return found;
    }
    #browser(): InspectingBrowserPort {
        let items: readonly string[] = [];
        let carried: CheckFault | undefined;
        let disturbed = 0;
        const { crashes, breakable } = this;
        return {
            open: (visit, fault) => {
                items = this.shows(this.visits.push(visit));
                carried = fault;
                return Promise.resolve({ status: 'done' });
            },
            see: () => {
                if (carried && crashes) return Promise.reject(new Error('gone'));
                if (carried && breakable) disturbed++;
                return Promise.resolve(disturbed > 0 ? [] : items.map((text) => shownAs(text)));
            },
            data: () => Promise.resolve({ status: 200, body: { items: [...items] } }),
            act: () => Promise.resolve({ status: 'done' }),
            read: () =>
                Promise.resolve({
                    path: '/todos',
                    title: 'Todos',
                    outline: '- list',
                    whole: true,
                    signals: [],
                }),
            holds: () => Promise.resolve(true),
            capture: () => Promise.resolve(new Uint8Array([1])),
            close: () => Promise.resolve(),
            get disturbed() {
                return disturbed;
            },
        };
    }
}
