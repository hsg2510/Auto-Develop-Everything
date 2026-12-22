/** One change between two versions of a file. Both texts occur exactly once in their version. */
interface Edit {
    readonly file: string;
    readonly before: string;
    readonly now: string;
}
export interface Commit {
    readonly message: string;
    readonly at: string;
    readonly edits: readonly Edit[];
}
export type Files = ReadonlyMap<string, string>;

const queueButton = `
function QueueButton({ waiting }: { readonly waiting: number }): ReactNode {
    const [open, setOpen] = useState(false);
    return (
        <p>
            <Button
                onClick={() => {
                    setOpen(true);
                }}
            >
                밀린 순서 보기
            </Button>
            {open && <span> 앞에 {waiting}건이 있습니다.</span>}
        </p>
    );
}

export function RepairsPage(): ReactNode {`;
const repairs = 'src/pages/repairs/repairs-page.tsx';
const tool = 'src/pages/tools/tool-page.tsx';
const checks = `            <Can anyOf={STAFF_ROLES}>
                <CheckNotes toolId={tool.id} />
            </Can>`;

/** Commits after the deployed one, oldest first. The folder `app` holds the last state. */
export const later: readonly Commit[] = [
    {
        message: '첫 화면에서 알림 화면으로 바로 간다',
        at: '2026-12-08T10:20:00+09:00',
        edits: [
            {
                file: 'src/pages/home/home-page.tsx',
                before: '<Link to="/my">반납 일정 보기</Link>',
                now: '<Link to="/my/notices">반납 일정 보기</Link>',
            },
        ],
    },
    {
        message: '수리 접수와 각재 견적을 다듬는다',
        at: '2026-12-11T17:05:00+09:00',
        edits: [
            { file: repairs, before: 'maxLength={30}', now: 'maxLength={40}' },
            { file: repairs, before: '수리비 표 보기', now: '수리비 살펴보기' },
            {
                file: repairs,
                before: queueButton,
                now: '\nexport function RepairsPage(): ReactNode {',
            },
            {
                file: repairs,
                before: '<PriceGuide />\n            <QueueButton waiting={repairs.length} />',
                now: '<PriceGuide />',
            },
            {
                file: 'server/routes/workshop.ts',
                before: 'item.length > 30',
                now: 'item.length > 40',
            },
            {
                file: 'src/pages/cutting/beam-panel.tsx',
                before: "disabled={length === ''}",
                now: "disabled={length === '' || !dried}",
            },
        ],
    },
    {
        message: '점검 기록은 운영진만 본다',
        at: '2026-12-15T09:40:00+09:00',
        edits: [
            { file: tool, before: '            <CheckNotes toolId={tool.id} />', now: checks },
            { file: tool, before: '', now: "import { Can } from '../../access/can.js';\n" },
            {
                file: tool,
                before: '',
                now: "import { STAFF_ROLES } from '../../session/roles.js';\n",
            },
            {
                file: 'server/routes/tools.ts',
                before: "'/:toolId/checks', (",
                now: "'/:toolId/checks', requireRole('staff', 'owner'), (",
            },
            {
                file: 'server/routes/tools.ts',
                before: '',
                now: "import { requireRole } from '../guards.js';\n",
            },
        ],
    },
];
/** Work in progress that nobody has committed. */
export const uncommitted: readonly Edit[] = [
    { file: 'src/pages/benches/benches-page.tsx', before: 'max={4}', now: 'max={6}' },
];

/** Takes edits back, last one first. */
export function undo(files: Files, edits: readonly Edit[]): Files {
    const result = new Map(files);
    for (const { file, before, now } of edits.toReversed()) {
        const parts = result.get(file)?.split(now) ?? [];
        if (parts.length !== 2) throw new Error('Edit does not fit: ' + file);
        result.set(file, parts.join(before));
    }
    return result;
}

function inFolder(...folders: readonly string[]) {
    return (file: string) => folders.some((folder) => file.startsWith(folder + '/'));
}
/** The first commits add the files group by group. A file belongs to the first group that fits. */
export const beginnings: readonly {
    readonly message: string;
    readonly at: string;
    readonly holds: (file: string) => boolean;
}[] = [
    {
        message: '자료 구조와 API',
        at: '2026-10-05T11:00:00+09:00',
        holds: inFolder('server', 'db'),
    },
    {
        message: '시험과 라벨 인쇄',
        at: '2026-10-19T14:30:00+09:00',
        holds: (file) => /\.(?:spec|test)\.tsx?$/u.test(file) || inFolder('scripts')(file),
    },
    {
        message: '강습과 목재 재단 화면',
        at: '2026-11-03T16:10:00+09:00',
        holds: inFolder('src/pages/classes', 'src/pages/cutting'),
    },
    { message: '나머지 화면', at: '2026-11-24T13:00:00+09:00', holds: () => true },
];
