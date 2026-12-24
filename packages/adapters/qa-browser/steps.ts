import { setTimeout as delay } from 'node:timers/promises';
import type { QaStep, QaTarget } from '@ade/contracts';
import type { QaStepResult } from '@ade/ports';
import type { ControlState } from './page-kit.js';
import { contentOf, find, locate, PATIENCE, type Control, type FailureReason } from './targets.js';
import type { VisitSession } from './visit.js';

type Operation = Exclude<Extract<QaStep, { target: QaTarget }>, { kind: 'remember' }>;
/** `detached`: the page has replaced the control in the meantime, and nothing was done. */
type Problem = FailureReason | 'detached' | undefined;
const LIMIT = { timeout: PATIENCE };
// Enough to recognize a list or a form without filling the history of a model.
const LONGEST_CONTENT = 1000;

function failed(reason: FailureReason): QaStepResult {
    return { status: 'failed', reason };
}
function usable(kind: Operation['kind']): (state: ControlState) => boolean {
    // A hint often explains why a control is disabled.
    if (kind === 'hover') return () => true;
    return ({ disabled, fixed }) => !disabled && !(kind === 'fill' && fixed);
}
function problemOf(error: unknown): Problem {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('intercepts pointer events')) return 'target-covered';
    if (/not attached|detached/u.test(message)) return 'detached';
    return message.includes('not enabled') ? 'target-disabled' : 'failed';
}

async function click(visit: VisitSession, control: Control, twice: boolean): Promise<void> {
    const { page } = visit;
    const grip = await control.evaluate((node) => globalThis.window.__adeQa?.grip(node));
    if (grip) {
        await page.mouse.click(grip.x, grip.y, { clickCount: 1 });
        if (twice) await page.mouse.click(grip.x, grip.y, { clickCount: 2 });
        return;
    }
    const press = (force: boolean) =>
        twice ? control.dblclick({ ...LIMIT, force }) : control.click({ ...LIMIT, force });
    try {
        await press(false);
    } catch (error) {
        // A person also hits a button that never stops moving.
        if (!String(error).includes('not stable') || problemOf(error) !== 'failed') throw error;
        await press(true);
    }
}
async function fill(visit: VisitSession, control: Control, value: string): Promise<void> {
    try {
        await control.fill(value, LIMIT);
    } catch (error) {
        if (!/Cannot type text|Malformed value/u.test(String(error))) throw error;
        // The field takes what it can, as it would from a person.
        await control.fill('', LIMIT);
        await visit.page.keyboard.type(value);
    }
    // Some pages look at a field only when a key goes up. This key changes nothing.
    await visit.page.keyboard.press('Shift');
}

async function visibleOption(visit: VisitSession, name: string): Promise<Control | undefined> {
    const options = await find(visit.page, { role: 'option', name });
    return options.length === 1 ? options[0] : undefined;
}
/** A list that a script draws is opened first, and then one of its choices is clicked. */
async function choose(visit: VisitSession, control: Control, option: string): Promise<Problem> {
    const until = Date.now() + PATIENCE;
    let opened = false;
    do {
        const index = await control.evaluate(
            (node, label) => globalThis.window.__adeQa?.option(node, label),
            option
        );
        if (index !== undefined && index >= 0) {
            await control.selectOption({ index }, LIMIT);
            return undefined;
        }
        if (index === undefined) {
            const choice = await visibleOption(visit, option);
            if (choice) {
                await choice.click(LIMIT);
                return undefined;
            }
            if (!opened) await control.click(LIMIT);
            opened = true;
        }
        await delay(100);
    } while (Date.now() < until);
    if (opened) await visit.page.keyboard.press('Escape');
    return 'option-missing';
}

async function attempt(visit: VisitSession, control: Control, step: Operation): Promise<Problem> {
    switch (step.kind) {
        case 'click':
        case 'double-click': {
            await click(visit, control, step.kind === 'double-click');
            return undefined;
        }
        case 'hover': {
            await control.hover(LIMIT);
            return undefined;
        }
        case 'fill': {
            await fill(visit, control, step.value);
            return undefined;
        }
        case 'select': {
            return choose(visit, control, step.option);
        }
    }
}
async function operate(visit: VisitSession, step: Operation): Promise<QaStepResult> {
    for (let left = 3; left > 0; left--) {
        const { page } = visit;
        const located = await locate(page, step.target, usable(step.kind));
        if (located.status === 'failed') return located;
        const problem = await attempt(visit, located.control, step).catch(problemOf);
        // A click that closes its own tab ends before the browser could confirm it.
        if (problem === undefined || page.isClosed()) return visit.arrive();
        if (problem !== 'detached') return failed(problem);
    }
    return failed('failed');
}

/** Puts the real values into the texts of a step. Undefined when the account is missing. */
function filled(step: Operation, { words }: VisitSession): Operation | undefined {
    const target = words.target(step.target);
    if (!target) return undefined;
    if (step.kind === 'fill') {
        const value = words.fill(step.value);
        return value === undefined ? undefined : { ...step, target, value };
    }
    if (step.kind !== 'select') return { ...step, target };
    const option = words.fill(step.option);
    return option === undefined ? undefined : { ...step, target, option };
}
/** Looks at a part of the page for a later comparison and tells what it shows. */
async function remember(visit: VisitSession, wanted: QaTarget): Promise<QaStepResult> {
    const target = visit.words.target(wanted);
    if (!target) return failed('account-missing');
    const located = await locate(visit.page, target, () => true);
    if (located.status === 'failed') return located;
    const content = await contentOf(visit.page, target);
    if (content === undefined) return failed('target-missing');
    visit.memory.keep(target, content);
    const shown = visit.words.hide(content);
    const cut = shown.length > LONGEST_CONTENT;
    return {
        status: 'done',
        content: cut ? shown.slice(0, LONGEST_CONTENT).toWellFormed() + '…' : shown,
    };
}
async function use(visit: VisitSession, step: Operation): Promise<QaStepResult> {
    const operation = filled(step, visit);
    return operation ? operate(visit, operation) : failed('account-missing');
}
export async function perform(visit: VisitSession, step: QaStep): Promise<QaStepResult> {
    // It only looks, so an answered dialog can still be the subject of the next check.
    if (step.kind === 'remember') return remember(visit, step.target);
    visit.alerts.begin();
    if ('target' in step) return use(visit, step);
    switch (step.kind) {
        case 'open': {
            const path = visit.words.fill(step.path, encodeURIComponent);
            return path === undefined ? failed('account-missing') : visit.go(path);
        }
        case 'reload': {
            return visit.reload();
        }
        case 'back': {
            return visit.back();
        }
        case 'press': {
            await visit.page.keyboard.press(step.key);
            return visit.arrive();
        }
        case 'resize': {
            return visit.resize(step.screen);
        }
    }
}
