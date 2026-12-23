import { bugSchema, type Bug } from '@ade/contracts';
import { bugId, type Finding } from './finding.js';
import { byText } from './state.js';

type Sighting = Pick<Bug, 'status' | 'firstSeenAt' | 'lastSeenAt' | 'seen' | 'reopened'>;

function sighting(known: Bug | undefined, at: number): Sighting {
    if (known === undefined)
        return { status: 'open', firstSeenAt: at, lastSeenAt: at, seen: 1, reopened: 0 };
    const { status, firstSeenAt, seen, reopened } = known;
    return {
        status: 'open',
        firstSeenAt,
        lastSeenAt: at,
        seen: seen + 1,
        reopened: status === 'open' ? reopened : reopened + 1,
    };
}
// The steps are only valid from the screen and for the role of the charter that made them.
function reproduction({ charter, ...finding }: Finding): Omit<Bug, keyof Sighting | 'id'> {
    const { specId, id: subjectId, role, start } = charter;
    const title = finding.title.trim() === '' ? charter.title : finding.title;
    return { version: 1, ...finding, title, specId, subjectId, role, start };
}
/** All known bugs of a project. Only this class changes the state of a bug. */
export class BugLog {
    readonly #bugs: Map<string, Bug>;

    constructor(bugs: readonly Bug[]) {
        this.#bugs = new Map(bugs.map((bug) => [bug.id, bug]));
    }

    /** Adds a bug, or refreshes the known one that has the same cause. */
    report(finding: Finding, at: number): Bug {
        const id = bugId(finding);
        const known = this.#bugs.get(id);
        return this.#save({ ...reproduction(finding), id, ...sighting(known, at) });
    }

    /** Takes over the result of a retest. Without a test that names it, a bug is not closed. */
    settle(
        id: string,
        { reproduced, tested }: { readonly reproduced: boolean; readonly tested: boolean },
        at: number
    ): Bug {
        const bug = this.#bugs.get(id);
        if (bug === undefined) throw new Error('Unknown bug');
        if (reproduced) return this.#save({ ...bug, ...sighting(bug, at) });
        return this.#save({ ...bug, status: tested ? 'closed' : 'needs-test' });
    }

    find(id: string): Bug | undefined {
        return this.#bugs.get(id);
    }

    all(): readonly Bug[] {
        return [...this.#bugs.values()].toSorted((one, other) => byText(one.id, other.id));
    }

    #save(value: Bug): Bug {
        const bug = bugSchema.parse(value);
        this.#bugs.set(bug.id, bug);
        return bug;
    }
}
