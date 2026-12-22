import type { ReportView, SourceCatalog, SourceFact, SourceView } from '@ade/contracts';
import { sampleView } from './sample.js';

const at = (file: string, line: number, symbol: string | null = null) => ({ file, line, symbol });
const need = { kind: 'setting', value: null, negated: false } as const;
const control = {
    kind: 'control',
    role: 'button',
    pages: ['/tasks'],
    region: ['새 작업'],
    shown: [],
    enabled: [],
    opens: null,
    calls: [],
    rules: [],
} as const;
const facts: readonly SourceFact[] = [
    {
        id: 'r-tasks',
        kind: 'route',
        path: '/tasks',
        needs: [{ ...need, kind: 'role', name: 'member | admin' }],
        linked: true,
        place: at('src/routes.tsx', 12),
    },
    {
        id: 'r-lab',
        kind: 'route',
        path: '/lab',
        needs: [],
        linked: false,
        place: at('src/routes.tsx', 20),
    },
    {
        ...control,
        id: 'c-save',
        name: '저장',
        enabled: [
            { ...need, name: '제목' },
            { ...need, name: '예상 시간', value: '4시간' },
        ],
        calls: [{ method: 'POST', path: '/api/tasks' }],
        place: at('src/new-task.tsx', 41, 'NewTask'),
    },
    {
        ...control,
        id: 'c-export',
        name: '내보내기',
        shown: [{ ...need, kind: 'flag', name: 'export' }],
        place: at('src/tasks.tsx', 77, 'Tasks'),
    },
    {
        id: 'p-create',
        kind: 'endpoint',
        method: 'POST',
        path: '/api/tasks',
        needs: [{ ...need, kind: 'session', name: 'user' }],
        rules: [{ field: 'title', rule: 'maxlength=40' }],
        effects: [{ entity: 'tasks', effect: 'create' }],
        place: at('server/tasks.ts', 18),
    },
    {
        id: 'd-tasks',
        kind: 'entity',
        name: 'tasks',
        fields: [
            { name: 'id', type: 'integer', required: true, unique: true, refers: null },
            { name: 'owner_id', type: 'integer', required: false, unique: false, refers: 'users' },
        ],
        place: at('db/schema.sql', 9),
    },
    {
        id: 't-create',
        kind: 'test',
        title: '작업을 만든다',
        status: 'skipped',
        pages: ['/tasks'],
        names: ['저장'],
        place: at('e2e/tasks.spec.ts', 5),
    },
];
const catalog: SourceCatalog = {
    version: 1,
    analyzer: 'typescript-v1',
    project: 'taskboard',
    revision: 'c0ffee1234'.repeat(4),
    dirty: true,
    build: { revision: 'facade9876'.repeat(4), relation: 'different' },
    analyzedAt: sampleView.run.startedAt,
    files: { read: 34, skipped: 2, unsupported: 1 },
    warnings: ['source-too-large'],
    facts,
    changes: [
        {
            file: 'src/new-task.tsx',
            commit: 'c0ffee1234'.repeat(4),
            at: sampleView.run.startedAt - 1000,
            sinceBuild: true,
        },
    ],
};
const link = { featureId: 'create-task', status: 'Linked', via: null } as const;
export const source: SourceView = {
    evidenceId: 'e-source',
    catalog,
    links: [
        { ...link, factId: 'c-save', basis: ['page', 'name', 'role'] },
        { ...link, factId: 'p-create', basis: ['request'], via: 'c-save' },
        { ...link, factId: 'd-tasks', basis: ['reference'], via: 'c-save' },
        { ...link, factId: 't-create', basis: ['reference'], via: 'c-save' },
    ],
    candidates: [
        { factId: 'r-lab', reason: 'hidden', needs: [] },
        {
            factId: 'c-export',
            reason: 'needs',
            needs: [{ ...need, kind: 'flag', name: 'export' }],
        },
    ],
    conflicts: [
        {
            id: 'x-limit',
            featureId: 'create-task',
            factId: 'c-save',
            kind: 'rule',
            source: 'maxlength=40',
            observed: 'maxlength=60',
            changed: true,
            stateIds: ['tasks'],
            evidenceIds: ['e-tasks'],
        },
    ],
    premises: [
        {
            id: 'm-save',
            factId: 'c-save',
            featureId: 'create-task',
            name: '저장',
            needs: [
                { ...need, name: '제목' },
                { ...need, name: '예상 시간', value: '4시간' },
            ],
            status: 'Supported',
            conditionId: 'rule-save',
        },
    ],
    unmatched: ['comment'],
};
/** The sample run as if it had been given the project of the service. */
export function withSource(patch: Partial<SourceView> = {}): ReportView {
    const [proof] = sampleView.evidence;
    if (!proof) throw new Error('Expected evidence');
    const sha256 = 'a'.repeat(64);
    const path = 'evidence/' + sha256 + '.json';
    const own = { ...proof, id: 'e-source', kind: 'source', collector: 'source-v1' } as const;
    return {
        ...sampleView,
        evidence: [...sampleView.evidence, { ...own, sha256, path }],
        source: { ...source, ...patch },
    };
}
