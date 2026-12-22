import type { Receipt } from '@ade/contracts';
import type { Launched, RunObserver, RunRef } from '@ade/ports';

/** Returns as soon as the first step is stored. A refusal before that is thrown here. */
export async function launch(
    ref: RunRef,
    work: (observer: RunObserver) => Promise<Receipt>
): Promise<Launched> {
    const begun = Promise.withResolvers<null>();
    const done = work({
        onEvent: () => {
            begun.resolve(null);
            return Promise.resolve();
        },
    });
    await Promise.race([begun.promise, done]);
    return { ref, done };
}
