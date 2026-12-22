import type { Locator, Page } from 'playwright';
import type { DispatchResult, Permit } from '@ade/ports';
import { inputSchema } from '@ade/contracts';
import type { ActionSpec, Scope, Visual } from '@ade/contracts';
import type { ServiceMemory } from './chromium.js';
import type { Binding } from './controls.js';
import type { NetworkGuard } from './network.js';
import { within } from './privacy.js';
import { settle } from './stability.js';

export interface PageSession extends ServiceMemory {
    readonly scope: Scope;
    readonly network: NetworkGuard;
    page: Page;
    stable: boolean;
}

function operable(spec: ActionSpec, { origin }: Scope): boolean {
    if (spec.disabled || spec.ambiguous || spec.sensitive) return false;
    return spec.href === undefined || within(spec.href, origin);
}
export function permitted(session: PageSession, spec: ActionSpec, permit: Permit): boolean {
    const { scope, stable } = session;
    if (!stable || !operable(spec, scope) || permit.effect === 'external') return false;
    if (permit.input !== undefined && !inputSchema.safeParse(permit.input).success) return false;
    if (!scope.allow.includes(permit.effect)) return false;
    if (scope.environment === 'sandbox' && scope.isolated) return true;
    if (spec.submit === true || spec.kind === 'fill' || spec.kind === 'select') return false;
    return permit.effect === 'read' || permit.effect === 'ui';
}

// A browser silently cuts a value at maxlength. The caller must not mistake the rest for it.
async function fill(target: Locator, value: string): Promise<boolean> {
    const before = await target.inputValue().catch(() => null);
    await target.fill(value);
    if (before === null) return true;
    const after = await target.inputValue();
    if (after.length >= value.length || !value.startsWith(after)) return true;
    await target.fill(before);
    return false;
}

async function choose(target: Locator, option: string | undefined): Promise<void> {
    if (option === undefined) throw new Error('missing option');
    await target.selectOption({ label: option });
}
/** Uses a drawn shape. Whatever lies above it at this point makes the click fail. */
async function aim(target: Locator, { point }: Visual): Promise<void> {
    const size = await target.evaluate((el) => ({
        width: el.clientWidth,
        height: el.clientHeight,
    }));
    const position = { x: point.x * size.width, y: point.y * size.height };
    await target.click({ position, timeout: 3000 });
}
async function operate({ action, target, option }: Binding): Promise<void> {
    switch (action.kind) {
        case 'click': {
            return action.visual ? aim(target, action.visual) : target.click();
        }
        case 'hover': {
            return target.hover();
        }
        case 'press': {
            if (!action.key) throw new Error('missing key');
            return target.press(action.key);
        }
        case 'fill': {
            return target.fill(action.fieldType === 'number' ? '1' : 'Sample');
        }
        case 'select': {
            return choose(target, option);
        }
        case 'scroll': {
            await target.hover();
            await target.page().mouse.wheel(0, 480);
        }
    }
}
/** False when the field did not accept the given value and was put back. */
async function perform(binding: Binding, { input }: Permit): Promise<boolean> {
    if (binding.action.kind === 'fill' && input !== undefined)
        return fill(binding.target, input.value);
    await operate(binding);
    return true;
}

export async function deliver(
    session: PageSession,
    binding: Binding,
    permit: Permit
): Promise<DispatchResult> {
    const { network } = session;
    network.begin(permit.effect, permit.withoutWrite !== true);
    let accepted: boolean;
    try {
        accepted = await perform(binding, permit);
        session.stable = await settle(session.page, network, session.book);
    } catch {
        network.finish();
        return { status: 'unknown', reason: 'dispatch-interrupted' };
    }
    if (network.finish())
        return permit.withoutWrite === true
            ? { status: 'rejected', reason: 'ownership-unconfirmed' }
            : { status: 'unknown', reason: 'blocked-network' };
    return accepted ? { status: 'sent' } : { status: 'rejected', reason: 'input-refused' };
}
