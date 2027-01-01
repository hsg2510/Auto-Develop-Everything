import type { ExploreAction, ExploreFinding } from '@ade/contracts';
import { shorten } from '@ade/quality';
import { ExploreVisit, type Arrival, type VisitParts } from './visit.js';

// Every attempt is a visit of its own. A longer list of actions is better than no time left.
const ATTEMPTS = 8;
export type Reproduced = Pick<ExploreFinding, 'status' | 'reason' | 'actions'>;

/** Tries a failure again in fresh browsers and leaves out what it does not need. */
export class Reproducer {
    constructor(private readonly parts: VisitParts) {}
    async confirm(
        start: string,
        actions: readonly ExploreAction[],
        invariant: string
    ): Promise<Reproduced> {
        const shown = await this.#shows(start, actions, invariant);
        if (!shown) {
            const reason = this.#stopped
                ? '다시 확인하기 전에 탐색이 끝났습니다.'
                : '새 브라우저에서는 다시 나타나지 않았습니다.';
            return { status: 'suspected', reason, actions };
        }
        let left = ATTEMPTS;
        const needed = await shorten(actions, async (rest) => {
            left -= 1;
            return left >= 0 && !this.#stopped && this.#shows(start, rest, invariant);
        });
        return { status: 'reproduced', reason: null, actions: needed };
    }

    get #stopped(): boolean {
        return this.parts.signal.aborted;
    }
    async #shows(
        start: string,
        actions: readonly ExploreAction[],
        invariant: string
    ): Promise<boolean> {
        const broken = ({ breaches, hindered }: Arrival) =>
            !hindered && breaches.some((breach) => breach.invariant === invariant);
        const visit = new ExploreVisit(this.parts);
        try {
            let here = await visit.open(start);
            for (const action of actions) {
                if (broken(here)) return true;
                if (here.state === undefined || this.#stopped) return false;
                here = await visit.act(action);
            }
            return broken(here);
        } finally {
            await visit.close();
        }
    }
}
