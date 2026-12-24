import { setTimeout as delay } from 'node:timers/promises';
import type { QaCheck, QaTarget } from '@ade/contracts';
import type { Passage } from './page-kit.js';
import { contentOf, find, PATIENCE, stateOf } from './targets.js';
import { occurrences, passageOf, sameText, solid, whole } from './text.js';
import type { VisitSession } from './visit.js';

const PACE = 100;
const SECOND_LOOK = 200;
// Beyond the usual patience as long as an answer of the service is still on its way.
const LONGER = 5000;
type Condition = () => Promise<boolean>;
interface Probe {
    readonly condition: Condition;
    /** Also true for a page that has not changed yet, so that one look proves too little. */
    readonly early: boolean;
}

async function passage(visit: VisitSession): Promise<Passage> {
    const text = await visit.page.evaluate(() => globalThis.window.__adeQa?.text());
    if (!text) throw new Error('page-unavailable');
    return text;
}
/**
 * Text that fades in or out may count as shown or not. Each check gets the benefit of the doubt,
 * because a wrong failure becomes a wrong bug report.
 */
function textProbe(visit: VisitSession, wanted: string, present: boolean): Probe {
    const said = () =>
        visit.alerts
            .texts({ questions: present })
            .some((text) => occurrences(passageOf(text), wanted) > 0);
    return {
        early: !present,
        condition: async () => {
            const text = await passage(visit);
            const shown = occurrences(present ? whole(text) : solid(text), wanted) > 0;
            return (shown || said()) === present;
        },
    };
}
function countProbe(visit: VisitSession, wanted: string, count: number): Probe {
    return {
        early: true,
        condition: async () => {
            const text = await passage(visit);
            const said = visit.alerts
                .texts({ questions: true })
                .reduce((sum, alert) => sum + occurrences(passageOf(alert), wanted), 0);
            const [least, most] = [solid(text), whole(text)].map((part) =>
                occurrences(part, wanted)
            );
            return [least, most, (most ?? 0) + said].includes(count);
        },
    };
}

type ControlCheck = Extract<QaCheck, { kind: 'control' }>;
function controlProbe(
    visit: VisitSession,
    target: ControlCheck['target'],
    state: ControlCheck['state']
): Probe {
    return {
        early: state === 'hidden',
        condition: async () => {
            const [control, ...others] = await find(visit.page, target);
            if (state === 'hidden') return control === undefined;
            if (!control || others.length > 0) return false;
            if (state === 'visible') return true;
            const { checked, disabled } = (await stateOf(control)) ?? {};
            if (state === 'checked' || state === 'unchecked')
                return checked === (state === 'checked');
            return disabled === (state === 'disabled');
        },
    };
}
function valueProbe(visit: VisitSession, target: ControlCheck['target'], value: string): Probe {
    return {
        early: false,
        condition: async () => {
            const [control, ...others] = await find(visit.page, target);
            if (!control || others.length > 0) return false;
            const state = await stateOf(control);
            return state?.values.some((actual) => sameText(actual, value)) === true;
        },
    };
}

function sameProbe(visit: VisitSession, target: QaTarget): Probe {
    return {
        early: true,
        condition: async () => visit.memory.matches(target, await contentOf(visit.page, target)),
    };
}

type PartCheck = Extract<QaCheck, { target: QaTarget }>;
function partProbe(visit: VisitSession, check: PartCheck): Probe | undefined {
    const { words } = visit;
    const target = words.target(check.target);
    if (!target) return undefined;
    switch (check.kind) {
        case 'control': {
            return controlProbe(visit, target, check.state);
        }
        case 'same': {
            return sameProbe(visit, target);
        }
        case 'value': {
            const value = words.fill(check.value);
            return value === undefined ? undefined : valueProbe(visit, target, value);
        }
    }
}
/** Undefined when a text needs an account that the role does not have. */
function probeOf(
    visit: VisitSession,
    check: Exclude<QaCheck, { kind: 'clean' }>
): Probe | undefined {
    if ('target' in check) return partProbe(visit, check);
    const { words } = visit;
    if (check.kind === 'address') {
        const path = words.fill(check.path, encodeURIComponent);
        if (path === undefined) return undefined;
        return { early: false, condition: () => Promise.resolve(visit.shows(path)) };
    }
    const text = words.fill(check.text);
    if (text === undefined) return undefined;
    return check.kind === 'text'
        ? textProbe(visit, text, check.present)
        : countProbe(visit, text, check.count);
}

/** Waits a short time for the condition. A page in transition simply does not hold it yet. */
export async function holds(visit: VisitSession, check: QaCheck): Promise<boolean> {
    if (check.kind === 'clean') return !visit.signals.has(check.signal);
    const probe = probeOf(visit, check);
    if (!probe) return false;
    const look: Condition = () => probe.condition().catch(() => false);
    const until = Date.now() + PATIENCE;
    do {
        if (await look()) {
            if (!probe.early) return true;
            await delay(SECOND_LOOK);
            if (await look()) return true;
        }
        await delay(PACE);
    } while (
        !visit.closed &&
        (Date.now() < until || (visit.guard.busy && Date.now() < until + LONGER))
    );
    return false;
}
