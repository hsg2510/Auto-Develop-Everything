import type {
    Breach,
    BrowserQaCard,
    BrowserQaTransition,
    ExploreAction,
    ExploreHistory,
    ExploreReport,
    QaPage,
    QaSignal,
    QaStep,
    ScreenState,
} from '@ade/contracts';
import type {
    BrowserQaFilesPort,
    CheckAnswer,
    ExploreEvent,
    ExplorerHostPort,
    InspectingBrowserPort,
    QaStepResult,
} from '@ade/ports';
import { ExploreAppHandler } from '../index.js';

export const done: QaStepResult = { status: 'done' };
/** One visit to an app that exists only in the memory of a test. */
export interface FakeVisit {
    path: string;
    count: number;
    readonly signals: QaSignal[];
    /** Names of everything that was pressed. */
    readonly pressed: string[];
}
export interface FakeApp {
    readonly card?: Partial<BrowserQaCard>;
    readonly actions: (state: ScreenState) => readonly ExploreAction[];
    readonly press: (name: string, visit: FakeVisit, nth: number) => QaStepResult;
    readonly judge?: (transition: BrowserQaTransition) => readonly Breach[];
    readonly observe?: () => CheckAnswer<ScreenState>;
    /** Whether the code of the project looks at the page for the n-th time. */
    readonly looks?: (nth: number) => boolean;
}
export function press(...names: readonly string[]): ExploreAction {
    const steps = names.map(
        (name): QaStep => ({ kind: 'click', target: { role: 'button', name } })
    );
    return { id: names.join(' '), steps };
}

function answer<T>(value: T): Promise<CheckAnswer<T>> {
    return Promise.resolve({ status: 'done', value });
}

/** An explorer whose browser, sandbox and files are replaced. */
export class ExploreWorld {
    readonly visits: FakeVisit[] = [];
    readonly events: ExploreEvent[] = [];
    readonly transitions: BrowserQaTransition[] = [];
    /** Where the code of the project has looked. */
    readonly observed: string[] = [];
    remembered: ExploreHistory | undefined;
    published: ExploreReport | undefined;
    readonly handler: ExploreAppHandler;
    constructor(private readonly app: FakeApp) {
        this.handler = new ExploreAppHandler({
            files: this.#files(),
            host: this.#host(),
            browser: () => this.#browser(),
            guard: { check: () => Promise.resolve() },
            clock: { now: () => 1 },
            observe: (event) => this.events.push(event),
        });
    }
    get names(): readonly string[] {
        return this.visits.flatMap(({ pressed }) => pressed);
    }

    #files(): BrowserQaFilesPort {
        return {
            seal: () => Promise.resolve({ folder: '/sealed', close: () => Promise.resolve() }),
            history: () => Promise.resolve({ version: 1, tries: [] }),
            remember: (_scope, history) => {
                this.remembered = history;
                return Promise.resolve();
            },
            capture: (_runId, name) => Promise.resolve(name + '.webp'),
            publish: (report) => {
                this.published = report;
                return Promise.resolve(['/report.json']);
            },
        };
    }
    #host(): ExplorerHostPort {
        const card: BrowserQaCard = {
            version: 1,
            starts: ['/todos'],
            role: 'guest',
            allow: { steps: ['click'], paths: ['/todos'] },
            invariants: [{ id: 'rule', title: 'The rule' }],
            ...this.app.card,
        };
        return {
            ready: () => Promise.resolve(),
            describe: () => answer(card),
            observe: async (_folder, hands) => {
                const { count = 0, path: screen = '' } = this.visits.at(-1) ?? {};
                this.observed.push(screen);
                if (this.app.looks?.(this.observed.length) ?? true)
                    await hands.use({ kind: 'page' });
                const own = this.app.observe?.();
                return own ?? { status: 'done', value: { screen, count } };
            },
            actions: (_folder, { state }) => answer(this.app.actions(state)),
            judge: (_folder, transition) => {
                this.transitions.push(transition);
                return answer(this.app.judge?.(transition) ?? []);
            },
        };
    }
    #browser(): InspectingBrowserPort {
        const visit: FakeVisit = { path: '/', count: 0, signals: [], pressed: [] };
        const nth = this.visits.push(visit);
        const page = (): QaPage => ({
            path: visit.path,
            title: '',
            outline: '- button "추가"',
            whole: true,
            signals: [...visit.signals],
        });
        return {
            open: ({ path }) => {
                visit.path = path;
                return Promise.resolve(done);
            },
            act: async (step) => {
                // Timers get their turn, as they do with a real browser.
                await new Promise((resolve) => setImmediate(resolve));
                if (step.kind !== 'click') return done;
                visit.pressed.push(step.target.name);
                return this.app.press(step.target.name, visit, nth);
            },
            read: () => Promise.resolve(page()),
            see: () => Promise.resolve([]),
            data: () => Promise.resolve({ status: 200, body: null }),
            holds: () => Promise.resolve(true),
            capture: () => Promise.resolve(new Uint8Array(1)),
            close: () => Promise.resolve(),
            disturbed: 0,
        };
    }
}
