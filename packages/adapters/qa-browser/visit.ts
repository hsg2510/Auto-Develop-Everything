import { setTimeout as delay } from 'node:timers/promises';
import type { Browser, BrowserContext, Page } from 'playwright';
import type { QaStepResult, QaVisit } from '@ade/ports';
import { owns, publicPath, showsAddress, type Home } from './addresses.js';
import { Alerts } from './alerts.js';
import type { CheckFault } from '@ade/contracts';
import { Disturbance } from './fault.js';
import { VisitGuard, type Reachable } from './guard.js';
import { Memory } from './memory.js';
import { pageKitScript } from './page-kit.js';
import { Permits } from './permits.js';
import type { Placeholders } from './placeholders.js';
import { SignalLog } from './signals.js';
import { bounded, settle } from './timing.js';

const screens = {
    desktop: { width: 1280, height: 720 },
    phone: { width: 390, height: 844 },
} as const;
// The first visit may wait for a development server that still builds the page.
const NAVIGATION = 30_000;
// Nobody leaves a page faster than this. Pages that save by themselves rely on it.
const LINGER = 1000;
const done: QaStepResult = { status: 'done' };
const unavailable: QaStepResult = { status: 'failed', reason: 'page-unavailable' };
const left: QaStepResult = { status: 'failed', reason: 'left-service' };
type Place = 'own' | 'foreign' | 'broken';

export interface VisitSettings {
    readonly home: Home;
    readonly words: Placeholders;
    readonly reachable: Reachable | undefined;
    /** Only a check that has to prove itself carries one. */
    readonly fault?: CheckFault | undefined;
}
async function isolated(browser: Browser, { origin, local }: Home): Promise<BrowserContext> {
    const context = await browser.newContext({
        viewport: screens.desktop,
        locale: 'ko-KR',
        serviceWorkers: 'block',
        acceptDownloads: false,
        // Certificates of a development server on this computer are signed by nobody.
        ignoreHTTPSErrors: local,
    });
    // A browser with a window lets a page copy text after a click. Without one it refuses.
    await context.grantPermissions(['clipboard-write'], { origin });
    await context.addInitScript({ content: pageKitScript });
    context.setDefaultTimeout(3000);
    context.setDefaultNavigationTimeout(NAVIGATION);
    return context;
}

/** One browser context from its entry to its end. Follows the person into new tabs and back. */
export class VisitSession {
    readonly alerts = new Alerts();
    readonly signals: SignalLog;
    readonly guard: VisitGuard;
    readonly memory = new Memory();
    readonly permits: Permits;
    readonly disturbance: Disturbance;
    #screen: keyof typeof screens = 'desktop';
    #shown: Page | undefined;
    #last: string;
    #closed = false;
    // When the last step ended. Zero when nothing on the page can be waiting any more.
    #acted = 0;
    readonly #visited = new WeakSet<Page>();
    private constructor(
        private readonly context: BrowserContext,
        private readonly settings: VisitSettings
    ) {
        const { home, words, reachable } = settings;
        const hide = (text: string) => words.hide(text);
        this.signals = new SignalLog(hide);
        this.permits = new Permits(home);
        this.disturbance = new Disturbance(settings.fault, home);
        this.guard = new VisitGuard({
            home,
            hide,
            reachable,
            signals: this.signals,
            disturbance: this.disturbance,
        });
        this.#last = home.origin;
    }
    static async start(browser: Browser, settings: VisitSettings): Promise<VisitSession> {
        const context = await isolated(browser, settings.home);
        try {
            const visit = new VisitSession(context, settings);
            visit.alerts.listen(context);
            await visit.guard.install(context);
            context.on('request', (request) => {
                visit.permits.learn(request);
            });
            await context.newPage();
            return visit;
        } catch (error) {
            await context.close();
            throw error;
        }
    }
    get closed(): boolean {
        return this.#closed;
    }
    get home(): Home {
        return this.settings.home;
    }
    get words(): Placeholders {
        return this.settings.words;
    }
    /** The tab that was opened last, as a person sees it in front. */
    get page(): Page {
        const page = this.context.pages().findLast((item) => !item.isClosed());
        if (!page) throw new Error('page-closed');
        return page;
    }
    /** Path of the current page without secrets. */
    get path(): string {
        const url = this.page.url();
        const own = owns(this.settings.home, url) ? url : this.#last;
        return publicPath(own, this.words.tokens);
    }
    shows(path: string): boolean {
        const url = this.page.url();
        const { home, words } = this.settings;
        return (
            owns(home, url) &&
            showsAddress(home.origin + publicPath(url, words.tokens), path, home.origin)
        );
    }

    async enter({ entry }: QaVisit, path: string): Promise<QaStepResult> {
        const entered = await this.#navigate((page) => this.#load(page, entry));
        if (entered.status === 'failed' || this.shows(path)) return entered;
        this.#acted = 0;
        return this.go(path);
    }
    async go(path: string): Promise<QaStepResult> {
        const url = new URL(path, this.settings.home.origin).href;
        // Going to the address of the page itself does nothing when it has a hash.
        return this.#navigate((page) =>
            page.url() === url && url.includes('#') ? this.#again(page) : this.#load(page, url)
        );
    }
    async reload(): Promise<QaStepResult> {
        return this.#navigate((page) => this.#again(page));
    }
    async back(): Promise<QaStepResult> {
        return this.#navigate((page) => page.goBack({ waitUntil: 'domcontentloaded' }));
    }
    async resize(screen: keyof typeof screens): Promise<QaStepResult> {
        this.#screen = screen;
        await this.page.setViewportSize(screens[screen]);
        return this.arrive();
    }
    /** To be called after every step. Waits for its effect and stays within the service. */
    async arrive(): Promise<QaStepResult> {
        await settle(this);
        this.#acted = Date.now();
        await this.#dropBlank();
        const { page } = this;
        const place = this.#place(page);
        if (place === 'foreign') {
            await this.#return(page);
            return left;
        }
        if (page !== this.#shown) await page.setViewportSize(screens[this.#screen]);
        this.#shown = page;
        if (place === 'broken') return unavailable;
        if (owns(this.settings.home, page.url())) {
            this.#visited.add(page);
            this.#last = page.url();
        }
        return done;
    }
    async close(): Promise<void> {
        this.#closed = true;
        await this.context.close();
    }

    #load(page: Page, url: string): Promise<unknown> {
        return page.goto(url, { waitUntil: 'domcontentloaded' });
    }
    #again(page: Page): Promise<unknown> {
        return page.reload({ waitUntil: 'domcontentloaded' });
    }
    async #navigate(work: (page: Page) => Promise<unknown>): Promise<QaStepResult> {
        await this.#linger();
        const { page } = this;
        this.guard.forget(page);
        const failure = await work(page).then(() => '', String);
        const result = await this.arrive();
        if (result.status === 'failed') return result;
        const status = this.guard.status(page) ?? 0;
        // The page may send the person on while it loads, or answer without any content.
        const usual =
            failure === '' ||
            failure.includes('interrupted by another navigation') ||
            (failure.includes('ERR_HTTP_RESPONSE_CODE_FAILURE') && status < 500);
        return usual && status < 500 ? result : unavailable;
    }
    /** Leaving the page would undo a change that it is about to send. */
    async #linger(): Promise<void> {
        const rest = this.#acted + LINGER - Date.now();
        if (rest <= 0) return;
        await delay(rest);
        if (this.guard.busy) await settle(this);
    }
    #place(page: Page): Place {
        const { home } = this.settings;
        const url = page.url();
        if (owns(home, url)) return this.guard.leaving(page) ? 'foreign' : 'own';
        if (!url.startsWith('chrome-error:')) return this.#written(page) ? 'own' : 'foreign';
        const destination = this.guard.destination(page);
        if (destination !== undefined && !owns(home, destination)) return 'foreign';
        const status = this.guard.status(page) ?? 0;
        return status >= 400 && status < 500 ? 'own' : 'broken';
    }
    /** A window that the service has opened and filled by itself, for example to print. */
    #written(page: Page): boolean {
        return /^(?:about:blank)?$/u.test(page.url()) && this.context.pages().indexOf(page) > 0;
    }
    /** A refused download leaves an empty tab behind. */
    async #dropBlank(): Promise<void> {
        const { page } = this;
        if (!this.#written(page)) return;
        const text = await bounded(
            page.evaluate(() => document.documentElement.textContent.trim()),
            1000
        ).catch(() => '');
        if (text === '') await page.close();
    }
    async #return(page: Page): Promise<void> {
        // A tab that never showed the service has nothing to go back to.
        if (this.context.pages().length > 1 && !this.#visited.has(page)) {
            await page.close();
            return;
        }
        await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => null);
        await settle(this);
        if (this.#place(page) === 'own') return;
        await page.goto(this.#last, { waitUntil: 'domcontentloaded' }).catch(() => null);
        await settle(this);
    }
}
