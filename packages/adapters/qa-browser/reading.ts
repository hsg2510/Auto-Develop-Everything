import { setTimeout as delay } from 'node:timers/promises';
import { qaPageSchema, type QaPage } from '@ade/contracts';
import type { Placeholders } from './placeholders.js';
import type { VisitSession } from './visit.js';

const MOST = 23_999;
const TEXT = 4096;

/** Password fields show dots to a person, but an outline has their content. */
function withoutPasswords(
    outline: string,
    passwords: readonly string[],
    words: Placeholders
): string {
    let masked = outline;
    for (const password of passwords) {
        const mask = words.mask(password);
        const written = password.replaceAll(/\s+/gu, ' ').trim();
        const endings = [written, JSON.stringify(written)].map((text) => ': ' + text);
        masked = masked
            .split('\n')
            .map((line) => {
                const ending = endings.find((text) => line.endsWith(text));
                return ending === undefined ? line : line.slice(0, 2 - ending.length) + mask;
            })
            .join('\n');
        // A short one would also be found in the middle of ordinary words.
        if (password.length >= 6) masked = masked.replaceAll(password, mask);
    }
    return masked;
}
function cut(outline: string): Pick<QaPage, 'outline' | 'whole'> {
    if (outline.length <= MOST) return { outline, whole: true };
    const end = outline.lastIndexOf('\n', MOST);
    return { outline: outline.slice(0, end > 0 ? end : MOST), whole: false };
}

async function describe(visit: VisitSession): Promise<Omit<QaPage, 'signals'>> {
    const { page, words, alerts } = visit;
    const passwords = await page.evaluate(() => globalThis.window.__adeQa?.passwords() ?? []);
    const snapshot = await page.ariaSnapshot({ timeout: 5000 });
    const outline = withoutPasswords(snapshot, passwords, words);
    // Dialogs come first, so that a long page cannot push them out.
    const said = alerts.read().map((text) => `- alert ${JSON.stringify(text)}`);
    return {
        path: words.hide(visit.path).slice(0, TEXT),
        title: words.hide(await page.title()).slice(0, TEXT),
        ...cut(words.hide([...said, outline].join('\n'))),
    };
}
/** A page that is just being replaced is read again. */
export async function read(visit: VisitSession): Promise<QaPage> {
    for (let left = 5; ; left--) {
        try {
            const page = await describe(visit);
            return qaPageSchema.parse({ ...page, signals: visit.signals.all });
        } catch (error) {
            if (left === 0 || visit.closed) throw error;
            await delay(200);
        }
    }
}

/** Picture of what a person sees now, without passwords and codes. */
export async function capture(visit: VisitSession): Promise<Uint8Array> {
    const { page, words } = visit;
    const fields = page.locator(
        'input[type=password], [autocomplete*=password], [autocomplete*=one-time]'
    );
    const secrets = words.secret === undefined ? [] : [page.getByText(words.secret)];
    return page.screenshot({
        type: 'webp',
        quality: 90,
        mask: [fields, ...secrets],
        maskColor: '#cfd8d4',
        timeout: 5000,
    });
}
