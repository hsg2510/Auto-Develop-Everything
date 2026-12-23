import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ActionSpec, InputChoice, Observation, Scope, SessionRecord } from '@ade/contracts';
import type {
    BrowserPort,
    DispatchResult,
    MarkerReading,
    Permit,
    SessionOutcome,
    SessionPort,
    SessionRef,
    SessionRequest,
    Shot,
} from '@ade/ports';

export const origin = 'https://shop.test';
interface Item {
    readonly name: string;
    readonly owner: 'human' | 'agent';
    done: boolean;
}
type Loss = 'before' | 'after';

/** A small service in memory. Its records outlive every browser and every explorer process. */
export class FakeSite {
    readonly items: Item[] = [
        { name: 'Spring poster', owner: 'human', done: false },
        { name: 'Guest list', owner: 'human', done: false },
    ];
    readonly log: string[] = [];
    readonly overlapping: string[] = [];
    readonly sessions = new Map<string, string>();
    /** Sessions whose stored state is missing on this computer. */
    readonly lostFiles = new Set<string>();
    readonly renamed = new Map<string, string>();
    signIn: 'ready' | 'manual' = 'ready';
    /** Loses the answer to the next creation, before or after the record is stored. */
    loseNext: Loss | undefined;
    latencyMs = 0;
    /** The help page offers an archive that an administrator has to open. */
    archive: 'none' | 'pending' | 'open' = 'none';
    /** Only signed-in visitors see and change the items. */
    privateItems = false;
    /** The next creation is stored, but its answer is a login page. */
    expireNext = false;
    /** How often a session was asked for. */
    logins = 0;
    /** The next deletion is ignored, and the site cannot be reached right afterwards. */
    failNextDeletion = false;
    unreachable = 0;
    /** The service asks for fewer requests and answers nothing else until this ends. */
    refusing = false;
    /** The help page shows its map only to visitors who followed the link. */
    guided = false;
    /** The help page offers a report that needs a ticket. Items are called tickets then. */
    report = false;
    /** A page that opens only once somebody has granted access. */
    vault: 'none' | 'closed' | 'open' = 'none';
    /** More sections that the help page can show, for runs that need much work. */
    topics = 0;
    /** Controls that a later version of the service no longer offers. */
    readonly removed = new Set<string>();
    /** Where the help page sends a visitor who asks for the hours. */
    hours: 'text' | 'page' = 'text';
    /** Every record has a page of its own that changes it. The page ends with the record. */
    details = false;
    /** Two articles with the same buttons: one that pays, one that saves and one that only shows. */
    goods = false;
    /** Time that the service takes to find a record again. */
    lookupMs = 0;
    /** What every page looks like. Without it the browser takes no captures. */
    picture: Shot | undefined;
    #writing = 0;

    get created(): readonly string[] {
        return this.log.filter((entry) => entry.startsWith('create ')).map((e) => e.slice(7));
    }
    get remaining(): readonly string[] {
        return this.items.filter((item) => item.owner === 'agent').map((item) => item.name);
    }
    get human(): readonly Item[] {
        return this.items.filter((item) => item.owner === 'human');
    }
    browser(): BrowserPort {
        return new FakeBrowser(this);
    }
    async write(change: () => void): Promise<void> {
        this.#writing++;
        if (this.#writing > 1) this.overlapping.push(this.log.at(-1) ?? '');
        try {
            await delay(this.latencyMs);
            change();
        } finally {
            this.#writing--;
        }
    }
    sessionPort(): SessionPort {
        return {
            ensure: async (request) => this.#ensure(request),
            discard: ({ id }) => {
                this.sessions.delete(id);
                return Promise.resolve();
            },
        };
    }
    async #ensure({ login, attended }: SessionRequest): Promise<SessionOutcome> {
        this.logins++;
        await delay(this.latencyMs);
        const [known] = this.sessions.keys();
        if (known === undefined && this.signIn === 'manual' && !attended)
            return { status: 'needs-user', kind: 'LoginRequired', reason: 'no-session' };
        const id = known ?? 'sn-' + randomUUID();
        this.sessions.set(id, login.role);
        const session: SessionRecord = {
            id,
            role: login.role,
            account: login.account,
            status: 'Valid',
            method: 'test-account',
            signals: ['logout-visible'],
            verifiedAt: Date.now(),
            expiresAt: null,
        };
        return { status: 'valid', session };
    }
}

const pageOf = (name: string) => '/items/' + name.toLowerCase().replaceAll(/[^a-z\d]+/gu, '-');

type Draft = Omit<ActionSpec, 'id' | 'disabled' | 'sensitive' | 'ambiguous'> &
    Partial<Pick<ActionSpec, 'disabled' | 'sensitive'>>;
type Status = DispatchResult['status'];
const sent = Promise.resolve<Status>('sent');
interface Control {
    readonly spec: ActionSpec;
    // Asks the service for a change, which a click without that right only reveals.
    readonly writes?: true;
    readonly run: (input?: InputChoice) => Promise<Status>;
}
class FakeBrowser implements BrowserPort {
    #url = '/';
    #followed = false;
    #name = '';
    #open = new Set<string>();
    #session: SessionRef | undefined;
    #revision = '';
    constructor(private readonly site: FakeSite) {}

    async open(url: string, _scope: Scope, session?: SessionRef): Promise<void> {
        await delay(this.site.latencyMs);
        if (session && this.site.lostFiles.has(session.id)) throw new Error('session-unavailable');
        if (this.site.unreachable > 0) {
            this.site.unreachable--;
            throw new Error('navigation-failed');
        }
        if (this.site.refusing) throw new Error('rate-limited');
        this.#session = session;
        this.#go(new URL(url).pathname);
        this.#followed = false;
    }
    async observe(): Promise<Observation> {
        await delay(this.site.latencyMs);
        this.#revision = randomUUID();
        const wall = this.#url === '/desk' && !this.#signedIn();
        const notices = this.#notices();
        return {
            revision: this.#revision,
            url: origin + this.#url,
            title: this.#url,
            headings: wall ? [] : [this.#url, ...this.#open],
            dialogs: [],
            summary: '',
            stable: true,
            network: [],
            actions: this.#offered().map(({ spec }) => spec),
            access: this.#access(wall),
            ...(notices.length > 0 ? { notices } : {}),
        };
    }
    #access(wall: boolean): Observation['access'] {
        if (this.#url === '/vault' && this.site.vault === 'closed') return { kind: 'forbidden' };
        if (this.#signedIn()) return { kind: 'signed-in' };
        return { kind: wall ? 'login-required' : 'anonymous', loginUrl: origin + '/login' };
    }
    #notices(): readonly string[] {
        if (this.#url !== '/help') return [];
        return [
            ...(this.site.archive === 'pending' ? ['Administrator approval is required.'] : []),
            ...(this.site.report && this.site.remaining.length === 0
                ? ['Create a ticket first.']
                : []),
        ];
    }
    async screenshot(): Promise<Shot | undefined> {
        await delay(0);
        return this.site.picture;
    }
    async appearance(): Promise<undefined> {
        await delay(0);
    }
    async locate(marker: string): Promise<MarkerReading> {
        await delay(this.site.lookupMs);
        const names = this.site.items.map(({ name }) => name);
        const listed =
            this.#url === '/items' ? names : names.filter((n) => pageOf(n) === this.#url);
        const regions = listed.filter((name) => name.includes(marker));
        return { matches: regions.length, regions };
    }
    async dispatch(spec: ActionSpec, permit: Permit): Promise<DispatchResult> {
        const control = this.#offered().find((item) => item.spec.id === spec.id);
        if (!control || permit.revision !== this.#revision)
            return { status: 'rejected', reason: 'stale-target' };
        await delay(this.site.latencyMs);
        if (this.site.refusing) return { status: 'unknown', reason: 'rate-limited' };
        if (control.writes && permit.withoutWrite)
            return { status: 'rejected', reason: 'write-needed' };
        const status = await control.run(permit.input);
        return status === 'sent' ? { status } : { status, reason: 'dispatch-interrupted' };
    }
    close(): Promise<void> {
        return Promise.resolve();
    }
    #signedIn(): boolean {
        return this.#session !== undefined && this.site.sessions.has(this.#session.id);
    }
    #go(url: string): void {
        this.#url = url;
        this.#followed = true;
        this.#name = '';
        this.#open = new Set();
    }
    #control(draft: Draft, run: Control['run']): Control {
        const name = this.site.renamed.get(draft.name) ?? draft.name;
        const key = JSON.stringify([name, draft.kind, draft.role, draft.context]);
        const id = 'a_' + createHash('sha256').update(key).digest('hex').slice(0, 24);
        const base = { disabled: false, sensitive: false, ambiguous: false };
        return { spec: { ...base, ...draft, name, id }, run };
    }
    #link(name: string, to: string): Control {
        const draft = { name, kind: 'click', role: 'link', context: 'nav Main' } as const;
        return this.#control({ ...draft, href: origin + to }, () => {
            this.#go(to);
            return sent;
        });
    }
    #toggle(name: string, disabled = false): Control {
        const draft = { name, kind: 'click', role: 'button', context: 'main' } as const;
        return this.#control({ ...draft, disabled }, () => {
            if (name === 'Show hours' && this.site.hours === 'page') this.#go('/hours');
            else this.#open.add(name + ' text');
            return sent;
        });
    }
    #saves(name: string): Control {
        const draft = { name, kind: 'click', role: 'button', context: 'main' } as const;
        const control = this.#control(draft, async () => {
            await this.site.write(() => {
                this.site.log.push(name + ' ' + this.#url);
            });
            this.#open.add(name + ' done');
            return sent;
        });
        return { ...control, writes: true };
    }
    #offered(): readonly Control[] {
        return this.#controls().filter(({ spec }) => !this.site.removed.has(spec.name));
    }
    #controls(): readonly Control[] {
        const links = [
            this.#link('Items', '/items'),
            this.#link('Help', '/help'),
            this.#link('Desk', '/desk'),
            ...(this.site.vault === 'none' ? [] : [this.#link('Vault', '/vault')]),
            ...(this.site.goods
                ? [this.#link('Lamp', '/goods/lamp'), this.#link('Chair', '/goods/chair')]
                : []),
        ];
        if (this.#url.startsWith('/goods/'))
            return [
                ...links,
                this.#toggle('Show size'),
                this.#saves('Buy now'),
                this.#saves('Favorite'),
            ];
        if (this.#url === '/vault')
            return this.site.vault === 'open' ? [...links, this.#toggle('Show ledger')] : links;
        if (this.#url === '/help')
            return [
                ...links,
                this.#toggle('Show hours'),
                ...(this.site.guided && !this.#followed ? [] : [this.#toggle('Show map')]),
                ...(this.site.archive === 'none'
                    ? []
                    : [this.#toggle('Open archive', this.site.archive === 'pending')]),
                ...Array.from({ length: this.site.topics }, (_, index) =>
                    this.#toggle('Show topic ' + String.fromCodePoint(65 + index))
                ),
                ...(this.site.report
                    ? [this.#toggle('Open report', this.site.remaining.length === 0)]
                    : []),
            ];
        if (this.#url === '/desk')
            return this.#signedIn() ? [...links, this.#toggle('Show shifts')] : links;
        const own = this.site.items.find(({ name }) => pageOf(name) === this.#url);
        if (own) return [...links, this.#update(own, 'section Item / row ' + own.name)];
        const items = this.#url === '/items' && (this.#signedIn() || !this.site.privateItems);
        return items ? [...links, ...this.#form(), ...this.#rows()] : links;
    }
    #form(): readonly Control[] {
        const noun = this.site.report ? 'ticket' : 'item';
        const context = 'form New ' + noun;
        const field = {
            name: 'Item name',
            kind: 'fill',
            role: 'textbox',
            fieldType: 'text',
            constraints: ['required=', 'maxlength=40'],
            filled: this.#name !== '',
            context,
        } as const;
        const submit = {
            name: 'Create ' + noun,
            kind: 'click',
            role: 'button',
            submit: true,
        } as const;
        return [
            this.#control(field, (input) => {
                this.#name = (input?.value ?? 'Sample').slice(0, 40);
                return sent;
            }),
            this.#control({ ...submit, context }, async () => this.#create()),
        ];
    }
    async #create(): Promise<Status> {
        const name = this.#name;
        if (name === '') return 'sent';
        const loss = this.site.loseNext;
        this.site.loseNext = undefined;
        if (loss === 'before') return 'unknown';
        await this.site.write(() => {
            this.site.items.push({ name, owner: 'agent', done: false });
            this.site.log.push('create ' + name);
        });
        this.#name = '';
        if (this.site.expireNext) this.site.sessions.clear();
        this.site.expireNext = false;
        return loss === 'after' ? 'unknown' : 'sent';
    }
    #update(item: Item, context: string): Control {
        const button = { kind: 'click', role: 'button', context } as const;
        return this.#control(
            { ...button, name: 'Update status', disabled: item.done },
            async () => {
                await this.site.write(() => {
                    item.done = true;
                    this.site.log.push('update ' + item.name);
                });
                return sent;
            }
        );
    }
    #rows(): readonly Control[] {
        return this.site.items.flatMap((item) => {
            const context = 'section Items / row ' + item.name;
            const button = { kind: 'click', role: 'button', context } as const;
            const link = this.#control(
                { ...button, name: 'Open', role: 'link', href: origin + pageOf(item.name) },
                () => {
                    this.#go(pageOf(item.name));
                    return sent;
                }
            );
            return [
                ...(this.site.details ? [link] : []),
                this.#update(item, context),
                this.#control({ ...button, name: 'Delete' }, async () => {
                    if (this.site.failNextDeletion) {
                        this.site.failNextDeletion = false;
                        this.site.unreachable = 1;
                        return 'unknown';
                    }
                    await this.site.write(() => {
                        const index = this.site.items.indexOf(item);
                        if (index !== -1) this.site.items.splice(index, 1);
                        this.site.log.push('delete ' + item.name);
                    });
                    return sent;
                }),
            ];
        });
    }
}
