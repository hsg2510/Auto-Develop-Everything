import type { AgentPlace, OriginState } from '@ade/contracts';
import type { ModuleFiles, OriginalsState, RestoreResult, SaveResult } from '@ade/ports';
import { draftMove, standingOf } from '@ade/quality';
import type { AdoptionDependencies } from './dependencies.js';

/** The originals, the draft and the registered checks at one moment. */
interface Copies {
    readonly state: OriginsView;
    readonly originals: ModuleFiles | undefined;
    readonly record: OriginState;
}
type OriginsView = OriginalsState;

export function checksOf(files: ModuleFiles | undefined): readonly string[] {
    return [...(files?.keys() ?? [])]
        .filter((name) => name.startsWith('checks/'))
        .map((name) => name.slice('checks/'.length, -'.mjs'.length))
        .toSorted();
}
function union(known: readonly string[], id: string): readonly string[] {
    return known.includes(id) ? known : [...known, id];
}

/** Moves checks between Git and the work folder. Overwrites only what has been an original. */
export class Originals {
    constructor(
        private readonly deps: Pick<AdoptionDependencies, 'originals' | 'records' | 'settings'>
    ) {}

    async state(place: AgentPlace): Promise<OriginalsState> {
        const { state } = await this.#copies(place);
        return state;
    }
    async restore(place: AgentPlace, discardDraft = false): Promise<RestoreResult> {
        const { records } = this.deps;
        const { state, originals, record } = await this.#copies(place);
        const id = state.originals;
        if (originals === undefined || id === null) return { ...state, backup: null };
        const known = union(record.known, id);
        const forced = state.draft === 'keep' && discardDraft;
        if (state.draft === 'keep' && !forced) {
            // The new original has been seen, although the draft was not made from it.
            if (known !== record.known) await records.remember(place, { ...record, known });
            return { ...state, backup: null };
        }
        const backup = forced ? await records.setAside(place) : null;
        if (state.draft === 'restore' || forced) await records.replaceDraft(place, originals);
        if (known !== record.known || record.base !== id)
            await records.remember(place, { ...record, base: id, known });
        return { ...state, draft: forced ? 'restore' : state.draft, backup };
    }
    /** Puts the registered checks into the project. Nothing unproven gets there. */
    async save(place: AgentPlace, replace = false): Promise<SaveResult> {
        const { records, originals, settings } = this.deps;
        const registered = await records.registered(place);
        if (registered === undefined) throw new Error('QA agent missing');
        const { state, originals: before, record } = await this.#copies(place);
        const id = records.identify(registered);
        const changed = id !== state.originals;
        const foreign = changed && checksOf(before).length > 0 && state.originals !== record.base;
        if (foreign && !replace) throw new Error('QA originals changed');
        // Git has gone on since these checks were registered. Saving them would take that back.
        if (state.registered === 'outdated' && !replace)
            throw new Error('QA registration outdated');
        const backup = changed && before ? await records.backUp(place, 'originals', before) : null;
        if (changed) await originals.write(place.project, registered);
        // From now on Git may see these files, and only these.
        const names = [...registered.keys()].map((name) => 'qa/' + name);
        const ignored = await settings.show(place.project, names);
        await records.remember(place, { ...record, base: id, known: union(record.known, id) });
        return { saved: id, changed, backup, ignored };
    }

    async #copies(place: AgentPlace): Promise<Copies> {
        const { records } = this.deps;
        // First, because a record of a newer version forbids everything else.
        const record = await records.origin(place);
        const originals = await this.deps.originals.read(place.project);
        const draft = await records.draft(place);
        const registered = await records.registered(place).catch(() => null);
        const idOf = (files: ModuleFiles | null | undefined) =>
            files ? records.identify(files) : undefined;
        const id = idOf(originals);
        // Nobody can tell what is in it, so it counts as work of the user.
        const draftId = draft === 'unreadable' ? draft : idOf(draft);
        const { known } = record;
        const state: OriginsView = {
            originals: id ?? null,
            checks: checksOf(originals),
            draft: draftMove({ originals: id, draft: draftId, known }),
            registered: standingOf({ originals: id, registered: idOf(registered), known }),
        };
        return { state, originals, record };
    }
}
