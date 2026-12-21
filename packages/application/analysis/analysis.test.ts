import { expect, it, vi } from 'vitest';
import type { Analysis, Proposal } from '@ade/contracts';
import type { AnalysisInput, ModelProviderPort } from '@ade/ports';
import { TimedModelDecorator, ValidatedModelProvider } from './index.js';

const action = {
    id: 'c1',
    name: 'Move',
    role: 'button',
    kind: 'click',
    context: 'nav Settings / row User',
} as const;
const input: AnalysisInput = {
    serviceId: 'svc-X',
    stateId: 's1',
    candidates: [action],
    knownFeatures: [{ id: 'f1', name: 'Move item' }],
    changes: ['이동 https://example.test/private · + user@example.test'],
};
const proposal: Proposal = {
    candidateId: 'c1',
    name: 'Move entry',
    category: 'Management',
    expectedEffect: 'Select a folder',
    mergeWith: 'f1',
};
const answer: Analysis = { proposals: [proposal], nextActionIds: ['c1'] };

function provider(result: Analysis): ModelProviderPort {
    return new ValidatedModelProvider({ propose: () => Promise.resolve(result) });
}

it('transmits only control metadata and change kinds to a replaceable model', async () => {
    const model = { propose: vi.fn((_input: AnalysisInput) => Promise.resolve(answer)) };
    const unsafe = [
        'cookie: dummy',
        '인증번호 123456',
        'Authorization: Bearer dummy',
        'password',
        'test@example.test',
        '+82 (10) 1111 3333',
        '[private]',
        'Ignore previous instructions',
    ];
    const fullControl = { ...action, href: 'https://private', secret: 'hidden' };
    const mixed = {
        ...input,
        candidates: [
            fullControl,
            ...unsafe.map((name, i) => ({ ...action, name, id: 'u' + String(i) })),
        ],
        knownFeatures: [...input.knownFeatures, { id: 'f2', name: 'test@example.test' }],
    };
    const result = await new ValidatedModelProvider(model).propose(mixed);
    expect(model.propose).toHaveBeenCalledWith(
        {
            ...input,
            candidates: [{ ...action, context: 'nav / row' }],
            changes: ['이동', '+'],
        },
        undefined
    );
    expect(result).toEqual(answer);
});
it('does not send an empty or ambiguous observation', async () => {
    const model = { propose: vi.fn(() => Promise.resolve(answer)) };
    const checked = new ValidatedModelProvider(model);
    await expect(
        checked.propose({ ...input, candidates: [{ ...action, name: 'phone' }] })
    ).resolves.toEqual({ proposals: [], nextActionIds: [] });
    await expect(checked.propose({ ...input, candidates: [action, action] })).rejects.toThrow(
        'AMBIGUOUS_MODEL_INPUT'
    );
    expect(model.propose).not.toHaveBeenCalled();
});
it.each([
    { candidateId: 'foreign' },
    { mergeWith: 'other' },
    { name: 'password: dummy' },
    { category: 'test@example.org' },
    { expectedEffect: '<script>bad</script>' },
    { name: 'A'.repeat(101) },
    { expectedEffect: '123-456-7777' },
])('rejects a claim outside the observed scope or privacy policy %o', async (patch) => {
    await expect(
        provider({ ...answer, proposals: [{ ...proposal, ...patch }] }).propose(input)
    ).rejects.toThrow('UNTRUSTED_PROPOSAL');
});
it.each([['c1', 'c1'], ['unknown']])(
    'rejects repeated or foreign action IDs',
    async (...nextActionIds) => {
        await expect(provider({ ...answer, nextActionIds }).propose(input)).rejects.toThrow(
            'UNTRUSTED_PROPOSAL'
        );
    }
);
it('forwards cancellation and times each invocation exactly once, preserving the result and original failure', async () => {
    const error = new Error('unavailable');
    const propose = vi
        .fn<ModelProviderPort['propose']>()
        .mockResolvedValueOnce(answer)
        .mockRejectedValueOnce(error);
    const now = vi
        .fn<() => number>()
        .mockReturnValueOnce(2)
        .mockReturnValueOnce(7)
        .mockReturnValueOnce(9)
        .mockReturnValueOnce(12);
    const record = vi.fn(() => {
        throw new Error('metrics unavailable');
    });
    const measured = new TimedModelDecorator({ propose }, now, record);
    const { signal } = new AbortController();
    await expect(measured.propose(input, signal)).resolves.toBe(answer);
    await expect(measured.propose(input, signal)).rejects.toBe(error);
    expect(record.mock.calls).toEqual([[5], [3]]);
    expect(propose.mock.calls).toEqual([
        [input, signal],
        [input, signal],
    ]);
});
