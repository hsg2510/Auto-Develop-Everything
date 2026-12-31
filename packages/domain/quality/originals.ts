/** Digests of the three copies of an agent. `known`: everything that has ever been an original. */
export interface AgentCopies {
    readonly originals: string | undefined;
    readonly draft: string | undefined;
    readonly registered: string | undefined;
    readonly known: readonly string[];
}
/**
 * What happens to the draft when the originals are restored. Only a draft whose content has been an
 * original can be replaced, because Git still has it.
 */
export function draftMove({
    originals,
    draft,
    known,
}: Omit<AgentCopies, 'registered'>): 'none' | 'same' | 'restore' | 'keep' {
    if (originals === undefined) return 'none';
    if (draft === originals) return 'same';
    return draft === undefined || known.includes(draft) ? 'restore' : 'keep';
}
/** `unsaved`: the registered checks exist nowhere in Git and must not be replaced. */
export function standingOf({
    originals,
    registered,
    known,
}: Omit<AgentCopies, 'draft'>): 'none' | 'same' | 'outdated' | 'unsaved' {
    if (registered === undefined) return 'none';
    if (registered === originals) return 'same';
    return known.includes(registered) ? 'outdated' : 'unsaved';
}
