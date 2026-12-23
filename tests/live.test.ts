import { expect, it } from 'vitest';
import type { ExploreRequest } from '@ade/contracts';
import { Lab } from './support/lab.js';

const live: Partial<ExploreRequest> = {
    environment: 'production',
    isolated: false,
    liveChanges: true,
    allow: ['input', 'unknown', 'create', 'update', 'delete'],
};
async function lab(): Promise<Lab> {
    const item = await Lab.create();
    item.site.goods = true;
    return item;
}

it('uses every control of a real service, each change once, and only asks about payments', async () => {
    await using it = await lab();
    const process = it.process();
    const receipt = await process.explore(live);
    const { log } = it.site;
    expect(log.filter((entry) => entry.startsWith('Favorite'))).toHaveLength(1);
    expect(log.filter((entry) => entry.startsWith('create'))).toHaveLength(1);
    expect(log.filter((entry) => entry.startsWith('Buy now'))).toEqual([]);

    const view = process.view(receipt);
    // A service that is not on this computer gets its pages at a calm pace by default.
    expect(view.scope).toMatchObject({ liveChanges: true, paceMs: 2000 });
    const names = new Map(
        view.states.flatMap(({ observation }) => observation.actions.map((a) => [a.id, a.name]))
    );
    const tries = view.attempts.filter(({ actionId }) => names.get(actionId) === 'Favorite');
    expect(tries.map(({ status, effect, reason }) => [status, effect, reason])).toEqual([
        ['Rejected', 'unknown', 'write-needed'],
        ['Observed', 'update', null],
    ]);
    const requests = view.autonomy?.interventions ?? [];
    expect(requests.map(({ kind, status }) => [kind, status])).toEqual([
        ['PaymentConfirmation', 'Waiting'],
    ]);
    expect(view.autonomy?.status).toBe('Waiting');
});

it('pays only where the user agreed, once, and never asks the same again', async () => {
    await using it = await lab();
    const first = it.process();
    const { serviceId, runId } = await first.explore(live);
    const [request] = first.view({ serviceId, runId }).autonomy?.interventions ?? [];
    if (request?.condition.type !== 'payment') throw new Error('No payment request');
    const { stateId } = request.condition.location;
    const asked = first.view({ serviceId, runId }).states.find(({ id }) => id === stateId);

    // The answer is kept with the run, so another process can continue with it.
    const second = it.process();
    await second.resolve(request.id, 'approve');
    await second.resume({ runId });
    const path = new URL(asked?.observation.url ?? '').pathname;
    expect(it.site.log.filter((entry) => entry.startsWith('Buy now'))).toEqual(['Buy now ' + path]);
    const after = second.view({ serviceId, runId }).autonomy?.interventions ?? [];
    expect(after.map(({ status }) => status)).toEqual(['Resolved']);
});

it('keeps a real service unchanged unless the user asks for changes', async () => {
    await using it = await lab();
    const process = it.process();
    await process.explore({ environment: 'production', isolated: false, allow: [] });
    expect(it.site.log).toEqual([]);
    await expect(
        process.explore({ ...live, environment: 'sandbox', isolated: true })
    ).rejects.toThrow('Restricted');
    await expect(process.explore({ ...live, allow: ['external'] })).rejects.toThrow('Restricted');
});
