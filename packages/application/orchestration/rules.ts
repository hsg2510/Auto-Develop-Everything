import { createHash } from 'node:crypto';
import type {
    ActionSpec,
    HypothesisRecord,
    InputChoice,
    LedgerChange,
    Step,
    UIState,
} from '@ade/contracts';
import {
    closestMarker,
    findRequirements,
    formsOf,
    hypothesesFor,
    validInput,
    type FormGroup,
} from '@ade/scenarios';
import type { RunJournal } from './journal.js';
import type { ActionRules, Moment, Seen } from './navigator.js';
import type { RequestDesk } from './requests.js';
import { isMutation } from './scheduler.js';

function formOf(state: UIState, action: ActionSpec): FormGroup | undefined {
    return formsOf(state).find(({ fields, submits }) =>
        [...submits, ...fields.flatMap((field) => field.actions)].some((a) => a.id === action.id)
    );
}
const textual = new Set(['text', 'textarea', 'search', '']);

/** Last checks before a control is used, and the records that follow from what it revealed. */
export class ExplorationRules implements ActionRules {
    constructor(
        private readonly journal: RunJournal,
        private readonly requests: RequestDesk
    ) {}
    refuse(moment: Moment): string | undefined {
        const { action, effect, local } = moment;
        const { writes } = this.journal.record;
        // It is about to run without network access for changes again, like the first time.
        const harmless = local === true && writes.harmless().includes(action.id);
        return isMutation(effect) && !harmless ? this.#restrict(moment) : undefined;
    }
    #restrict({ action, effect, kind, state, path }: Moment): string | undefined {
        const { record } = this.journal;
        if (kind !== 'explore' && kind !== 'cleanup') return 'write-guard';
        // The cleanup desk has just proven that the record is unchanged and still ours.
        if (kind === 'cleanup') return undefined;
        if (record.frozen()) return 'write-frozen';
        if (record.writes.sent(action.id)) return 'write-guard';
        // Owned records are needed until the end, where removing them also explores deletion.
        if (effect === 'delete' && record.plan.cleanup) return 'cleanup';
        const form = formOf(state, action);
        if (form?.fields.some((field) => field.required && !field.complete) === true)
            return 'form-incomplete';
        const marker = this.#entered(path);
        const spent = marker !== undefined && record.writes.spent(marker);
        return effect === 'create' && spent && form !== undefined ? 'marker-used' : undefined;
    }
    input({ action, state, path }: Moment): InputChoice | undefined {
        const { record } = this.journal;
        if (record.scope.policyVersion === 1) return undefined;
        return validInput(
            action,
            this.#needsMarker(action, state, path) ? record.writes.nextMarker() : undefined
        );
    }
    // The first free text of a form that creates something identifies the new record.
    #needsMarker(action: ActionSpec, state: UIState, path: readonly Step[]): boolean {
        const { record } = this.journal;
        const form = formOf(state, action);
        const creates = form?.submits.some(
            (submit) => record.policy.evaluate(submit, state.observation).effect === 'create'
        );
        if (form === undefined || creates !== true) return false;
        const entered = this.#entered(path);
        if (entered !== undefined && !record.writes.spent(entered)) return false;
        const texts = form.fields
            .flatMap((field) => field.actions)
            .filter((a) => a.kind === 'fill');
        const first = texts.find((a) => textual.has(a.fieldType ?? '')) ?? texts[0];
        return first?.id === action.id;
    }
    #entered(path: readonly Step[]): string | undefined {
        return path.findLast((step) => step.input?.marker !== undefined)?.input?.marker;
    }
    /** Record that this change is about: the owned one next to the control, or the one entered. */
    marker({ action, effect, state, path }: Moment): string | undefined {
        if (!isMutation(effect)) return undefined;
        const { observation } = state;
        const { record } = this.journal;
        const entered = this.#entered(path);
        // A second record never borrows the marker of the first one.
        if (effect === 'create')
            return entered !== undefined && !record.writes.spent(entered) ? entered : undefined;
        const owned = closestMarker(action, observation, record.autonomy.resources.markers());
        return owned ?? entered;
    }

    examine({ state, path, attempt, analysis }: Seen): readonly LedgerChange[] {
        const role = state.role ?? this.journal.record.plan.scope.role;
        if (state.observation.access?.kind === 'forbidden')
            return this.#forbidden(state, path, role);
        if ((attempt.input?.partition ?? 'valid') !== 'valid') return [];
        const guesses = [...hypothesesFor(state), ...inferred(state.id, analysis?.domain ?? [])];
        return [...this.#requirements(state, role), ...this.#hypotheses(guesses)];
    }
    #forbidden(state: UIState, path: readonly Step[], role: string): readonly LedgerChange[] {
        const last = path.at(-1);
        if (!last) return [];
        return this.requests.raise({
            kind: 'PermissionRequired',
            reason: '접근 권한이 없는 화면입니다: ' + state.template,
            condition: {
                type: 'access',
                location: { role, stateId: state.id, path },
                actionId: last.actionId,
            },
            affected: [{ stateId: last.from, actionId: last.actionId }],
        });
    }
    #requirements(state: UIState, role: string): readonly LedgerChange[] {
        const { requirements } = this.journal.record.autonomy;
        return findRequirements(state, role).flatMap((signal) => {
            const id = 'need-' + digest([signal.key]);
            const { record, created } = requirements.raise(signal, id);
            return created ? [{ type: 'requirement', record } as const] : [];
        });
    }
    #hypotheses(records: readonly HypothesisRecord[]): readonly LedgerChange[] {
        const { autonomy } = this.journal.record;
        return records
            .filter((item) => !autonomy.knows(item.id))
            .map((record) => ({ type: 'hypothesis', record }));
    }
}
export function digest(parts: readonly string[]): string {
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
}
/** Model output stays a labelled guess until an experiment supports it. */
function inferred(
    stateId: string,
    domain: readonly { candidateId: string; entity: string; rule: string }[]
): readonly HypothesisRecord[] {
    return domain.map(({ candidateId, entity, rule }) => ({
        id: 'guess-' + digest([stateId, candidateId, entity, rule]),
        origin: 'inference',
        stateId,
        entity,
        rule,
        actionId: candidateId,
        status: 'Proposed',
        evidenceIds: [],
    }));
}
