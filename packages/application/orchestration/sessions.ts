import type {
    Affected,
    LedgerChange,
    LoginPlan,
    SessionRecord,
    Step,
    UIState,
} from '@ade/contracts';
import type { SessionOutcome } from '@ade/ports';
import type { RunJournal } from './journal.js';
import type { Navigator } from './navigator.js';
import type { RequestDesk } from './requests.js';

const defaults: LoginPlan = { role: 'member', account: 'primary', policy: 'auto' };
const MAX_WALLS = 10;
const MAX_LOSSES = 3;
interface Wall {
    readonly state: UIState;
    readonly path: readonly Step[];
    readonly loginUrl: string;
}

/** Decides when a role needs a login and what happens to the work that waits for it. */
export class SessionDesk {
    readonly login: LoginPlan;
    readonly #explicit: boolean;
    // One unattended try per process. Repeating a refused login only locks accounts.
    #tried = false;
    #losses = 0;
    readonly #opened = new Set<string>();
    constructor(
        private readonly journal: RunJournal,
        private readonly requests: RequestDesk
    ) {
        const { login } = journal.record.plan;
        this.login = login ?? defaults;
        this.#explicit = login !== null;
    }
    ready(role: string): boolean {
        const { record } = this.journal;
        return role === record.plan.scope.role || record.autonomy.session(role) !== undefined;
    }
    #walls(): readonly Wall[] {
        const { record } = this.journal;
        const guest = record.plan.scope.role;
        const walls = new Map<string, Wall>();
        for (const state of record.states.all()) {
            const { access, url } = state.observation;
            if ((state.role ?? guest) !== guest || access?.kind !== 'login-required') continue;
            const path = record.pathTo(state.id);
            const last = path?.at(-1);
            const key = last?.actionId ?? state.template;
            if (path && !walls.has(key))
                walls.set(key, { state, path, loginUrl: access.loginUrl ?? url });
        }
        return [...walls.values()];
    }
    /** An offered login counts only when the user asked for a signed-in role. */
    #entry(): string | undefined {
        const [wall] = this.#walls();
        if (wall) return wall.loginUrl;
        if (!this.#explicit) return undefined;
        for (const { observation } of this.journal.record.states.all())
            if (observation.access?.loginUrl !== undefined) return observation.access.loginUrl;
        return undefined;
    }
    due(): boolean {
        if (this.login.policy === 'never') {
            if (this.#walls().length > 0) this.journal.record.warn('login-declined');
            return false;
        }
        if (this.#tried || this.login.role === this.journal.record.plan.scope.role) return false;
        const { role } = this.login;
        return !this.#opened.has(role) && (this.ready(role) || this.#entry() !== undefined);
    }
    #waiting(): readonly Affected[] {
        return this.#walls().flatMap(({ path }) => {
            const last = path.at(-1);
            return last ? [{ stateId: last.from, actionId: last.actionId }] : [];
        });
    }

    /** Obtains a verified session and starts exploring in its role. False means it has to wait. */
    async establish(navigator: Navigator, attended: boolean): Promise<boolean> {
        this.#tried = true;
        return (await this.#authenticate(attended)) && (await this.#enter(navigator));
    }
    /** Signs in again while a change is still open. Exploring in the role goes on afterwards. */
    async renew(): Promise<void> {
        if (this.due()) this.#tried = !(await this.#authenticate(false));
    }
    async #authenticate(attended: boolean): Promise<boolean> {
        const loginUrl = this.#entry() ?? this.#known();
        if (loginUrl === undefined) return false;
        const { runtime, record } = this.journal;
        const [wall] = this.#walls();
        const protectedUrl = wall?.state.observation.url;
        const outcome = await runtime.sessions.ensure(
            {
                scope: record.scope,
                login: this.login,
                loginUrl,
                attended,
                ...(protectedUrl === undefined || protectedUrl === loginUrl
                    ? {}
                    : { protectedUrl }),
            },
            runtime.signal
        );
        if (outcome.status !== 'valid') {
            await this.#ask(outcome, loginUrl);
            return false;
        }
        await this.#accept(outcome.session);
        return true;
    }
    // After a restart the wall may only be known from the request it caused.
    #known(): string | undefined {
        for (const { condition } of this.requests.open())
            if (condition.type === 'session') return condition.loginUrl;
        return undefined;
    }
    async #ask(outcome: Exclude<SessionOutcome, { status: 'valid' }>, loginUrl: string) {
        const { role, account } = this.login;
        const changes = this.requests.raise({
            kind: outcome.status === 'needs-user' ? outcome.kind : 'LoginRequired',
            reason: outcome.reason,
            condition: { type: 'session', role, account, loginUrl },
            affected: this.#waiting(),
        });
        await this.journal.commit('InterventionChanged', changes);
    }
    async #accept(session: SessionRecord): Promise<void> {
        const changes: LedgerChange[] = [{ type: 'session', session }];
        await this.journal.commit('SessionChanged', changes);
        const basis = 'Playwright 확인: ' + session.signals.join(', ');
        for (const { id, condition } of this.requests.open()) {
            if (condition.type !== 'session' || condition.role !== session.role) continue;
            if (
                this.journal.record.autonomy.interventions.get(id).snapshot().status !==
                'Rechecking'
            )
                await this.requests.recheck(id);
            await this.requests.resolve(id, basis);
        }
    }
    /** Opens the seed in the new role, then the paths that ended at the login wall. */
    async #enter(navigator: Navigator): Promise<boolean> {
        const { role } = this.login;
        const opened = await navigator.open(role, { kind: 'seed' });
        if (opened.status !== 'done') return false;
        this.#opened.add(role);
        for (const { path } of this.#walls().slice(0, MAX_WALLS)) {
            if (path.length === 0 || this.#passed(role, path)) continue;
            const outcome = await navigator.travel(role, path);
            if (outcome.status === 'lost') return false;
        }
        return true;
    }
    #passed(role: string, path: readonly Step[]): boolean {
        const { record } = this.journal;
        const control = path.at(-1)?.actionId;
        return record.states.all().some((state) => {
            const wall = state.observation.access?.kind === 'login-required';
            return !wall && state.role === role && state.path.at(-1) === control;
        });
    }
    /** The service no longer accepts the session. Its work waits for a new one. */
    async lost(role: string, used?: string): Promise<void> {
        const session = this.journal.record.autonomy.session(role);
        // Another worker may have signed in again since this one opened its page.
        if (!session || (used !== undefined && used !== session.id)) return;
        const { sessions } = this.journal.runtime;
        await this.journal.commit('SessionChanged', [
            { type: 'session', session: { ...session, status: 'Expired' } },
        ]);
        await sessions.discard({ id: session.id, role }, this.journal.record.scope);
        this.#opened.delete(role);
        this.#losses++;
        this.#tried = this.#losses > MAX_LOSSES;
        if (!this.#tried) return;
        const loginUrl = this.#entry() ?? this.journal.record.plan.url;
        await this.#ask({ status: 'unavailable', reason: 'session-lost-repeatedly' }, loginUrl);
    }
}
