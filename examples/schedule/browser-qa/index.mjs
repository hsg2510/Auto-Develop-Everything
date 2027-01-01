// The disposable schedule in tests/support/flow.ts. A viewer can inspect but never submit.
export default {
    version: 1,
    starts: ['/flow'],
    allow: { paths: ['/flow'], steps: ['reload', 'resize'] },
    invariants: [
        { id: 'stored-time', title: '입력과 요약에 저장된 시각이 보인다', criterion: 'FLOW-01' },
        { id: 'no-edit', title: '변경 전에는 저장할 수 없다', criterion: 'FLOW-02' },
    ],
    async observe(qa) {
        const input = await qa.one({ label: '시작 시간' });
        const summary = await qa.one({ css: '.summary span' });
        const save = await qa.one({ role: 'button', name: '저장' });
        const { body } = await qa.data('/api/schedule');
        if (typeof body.start !== 'string') throw new Error('저장 시각을 확인할 수 없습니다.');
        return {
            screen: 'schedule',
            shown: input.value,
            summary: summary.text,
            frozen: save.disabled,
            saved: body.start,
        };
    },
    actions({ state }) {
        if (!state.frozen) return [];
        return [
            { id: 'refresh', steps: [{ kind: 'reload' }] },
            { id: 'phone', steps: [{ kind: 'resize', screen: 'phone' }] },
            { id: 'desktop', steps: [{ kind: 'resize', screen: 'desktop' }] },
        ];
    },
    judge({ after }) {
        const issues = [];
        if (after.shown !== after.saved || after.summary !== after.saved) {
            issues.push({
                invariant: 'stored-time',
                expected: after.saved,
                actual: [after.shown, after.summary].join(' / '),
            });
        }
        if (!after.frozen)
            issues.push({ invariant: 'no-edit', expected: 'disabled', actual: 'enabled' });
        return issues;
    },
};
