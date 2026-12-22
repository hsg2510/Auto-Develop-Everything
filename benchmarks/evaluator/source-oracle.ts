// Written from the project of the tool workshop and the comments of the source contract, before any
// result of an analyzer was seen. No fixture imports or generated answers. Correct a mistake only by
// raising the version and stating the reason. The evaluator test pins the SHA-256 of this file.
//
// The key describes the files that are checked out. The running service was built from an earlier
// commit. Where the two differ, an entry says so.
//
// - Positions are texts that occur once in a file. Line numbers follow from the project at run time.
// - A control that a list of data describes has two places: the entry with its name and the use of
//   the component that passes the name on. The contract allows for both readings.
// - Fields that a single button submits belong to the feature of that button, as in all reports.
// - Needs for records or a loaded answer are not part of the key. Their wording is free.
import type { Need, SourceCandidate, SourceConflict, SourcePremise } from '@ade/contracts';

export const sourceVersion = 'corner-workshop-1';

/** The element or the entry of a list around a text that occurs once, or once after another text. */
export interface Spot {
    readonly file: string;
    readonly near: string;
    /** Name of the element. Without one, only the lines of the text itself count. */
    readonly tag?: string;
    readonly after?: string;
}
export interface SourceControl {
    /** Route on whose page it is, or '*' for the frame around all pages. */
    readonly page: string;
    /** Further pages with the same control, because they share a frame. */
    readonly also?: readonly string[];
    readonly label: string;
    /** Part of its context that tells it apart from a control with the same name. */
    readonly within?: string;
    /** Empty when only the deployed version has it. Several when nobody can tell which one it is. */
    readonly spots: readonly Spot[];
    readonly shown?: readonly Need[];
    readonly enabled?: readonly Need[];
    /** Requests that its handler makes. */
    readonly calls?: readonly string[];
    /** Limits that apply to its value. */
    readonly limits?: readonly string[];
    /** Submitted by the named button of the same page, so it is no feature of its own. */
    readonly submittedBy?: string;
    /** Equally good places. No link may choose one of them. */
    readonly ambiguous?: true;
    /** Set for everything that the visitor cannot see in the running service. */
    readonly candidate?: SourceCandidate['reason'];
}

const need =
    (kind: Need['kind']) =>
    (name: string, value: string | null = null): Need => ({ kind, name, value, negated: false });
const [role, permission, flag, setting, control] = [
    need('role'),
    need('permission'),
    need('flag'),
    need('setting'),
    need('control'),
] as const;
const staff = role('staff | owner');
const laser = flag('laser-cutting');

const pages = 'src/pages/';
/** Shorthand for elements of one file. */
function inFile(file: string) {
    return (tag: string, near: string, after?: string): Spot => ({
        file: pages + file,
        near,
        tag,
        ...(after === undefined ? {} : { after }),
    });
}
const frame = inFile('app-layout.tsx');
const home = inFile('home/home-page.tsx');
const visit = inFile('home/visit.tsx');
const tools = inFile('tools/tools-page.tsx');
const tool = inFile('tools/tool-page.tsx');
const loan = inFile('tools/loan-box.tsx');
const benches = inFile('benches/benches-page.tsx');
const repairs = inFile('repairs/repairs-page.tsx');
const board = inFile('cutting/board-panel.tsx');
const beam = inFile('cutting/beam-panel.tsx');
const courses = inFile('classes/courses-page.tsx');
const mine = inFile('my/my-layout.tsx');
const loans = inFile('my/loans-page.tsx');
const notices = inFile('my/notices-page.tsx');
const stock = inFile('staff/stock-page.tsx');
const laserPage = inFile('laser/laser-page.tsx');
const display = inFile('board/board-page.tsx');

type Rest = Partial<Omit<SourceControl, 'page' | 'label' | 'spots'>>;
function on(page: string) {
    return (
        label: string,
        spot: Spot | readonly Spot[] | null,
        rest: Rest = {}
    ): SourceControl => ({
        page,
        label,
        spots: spot === null ? [] : 'file' in spot ? [spot] : spot,
        ...rest,
    });
}
const everywhere = on('*');
function menu(label: string): SourceControl {
    const entry = { file: pages + 'app-layout.tsx', near: `label: '${label}'` };
    return everywhere(label, [entry, frame('NavLink', 'key={item.to}')]);
}
function tab(label: string): SourceControl {
    const entry = { file: pages + 'tools/tool-page.tsx', near: `label: '${label}'` };
    return on('/tools/:id')(label, [entry, tool('Tabs', 'items={TABS}')]);
}
const [atHome, atTools, atTool, atBenches, atRepairs, atCutting, atClasses, atLoans, atNotices] = [
    on('/'),
    on('/tools'),
    on('/tools/:id'),
    on('/benches'),
    on('/repairs'),
    on('/cutting'),
    on('/classes'),
    on('/my'),
    on('/my/notices'),
] as const;
const [atStock, atLaser, atBoard] = [on('/staff/stock'), on('/laser'), on('/board')] as const;
const rulesOpen = { shown: [control('이용 규칙 보기')] };
const submitted = { submittedBy: '수리 맡기기' };

export const sourceControls: readonly SourceControl[] = [
    everywhere('모퉁이 공방', frame('Link', '모퉁이 공방')),
    ...['공구 빌리기', '작업대', '고쳐 쓰기', '목재 재단', '강습', '내 공방'].map((name) =>
        menu(name)
    ),
    everywhere('레이저 절단', frame('NavLink', '레이저 절단'), {
        shown: [laser],
        candidate: 'needs',
    }),
    everywhere('재고 관리', frame('NavLink', '재고 관리'), { shown: [staff], candidate: 'needs' }),

    atHome('공구 둘러보기', home('Link', '공구 둘러보기')),
    atHome('반납 일정 보기', home('Link', '반납 일정 보기')),
    atHome('이용 방법 펼치기', home('Button', '이용 방법 펼치기')),
    atHome('강습부터 듣기', home('Link', '강습부터 듣기'), {
        shown: [control('이용 방법 펼치기')],
    }),
    // Only the width of the window decides which of the two is on the page.
    atHome(
        '오시는 길 보기',
        ['VisitCard', 'VisitBar'].map((name) => visit('Button', '오시는 길 보기', name)),
        { ambiguous: true }
    ),

    atTools('공구 이름', tools('TextField', 'label="공구 이름"'), { limits: ['maxlength=20'] }),
    atTools('분류', tools('SelectField', 'label="분류"')),
    atTools('빌릴 수 있는 것만', tools('CheckField', 'label="빌릴 수 있는 것만"')),
    atTools('조건 지우기', tools('Button', '조건 지우기')),
    atTools('자세히 보기', tools('Link', '자세히 보기')),

    tab('설명'),
    tab('지난 대여'),
    atTool('더 오래된 기록 보기', tool('Button', '더 오래된 기록 보기'), {
        shown: [control('지난 대여')],
    }),
    atTool('돌아오면 알림 받기', tool('Button', '돌아오면 알림 받기'), {
        calls: ['POST /api/tools/:id/waits'],
    }),
    // The deployed version shows it to everybody.
    atTool('점검 기록 보기', tool('Button', '점검 기록 보기'), {
        shown: [staff],
        calls: ['GET /api/tools/:id/checks'],
    }),
    atTool('공구 목록으로', tool('Link', '공구 목록으로')),
    atTool('대여 기간', loan('SelectField', 'label="대여 기간"')),
    atTool('보증 안내를 읽었습니다', loan('CheckField', 'label="보증 안내를 읽었습니다"')),
    atTool('빌리기', loan('Button', '빌리기'), {
        enabled: [setting('대여 기간'), setting('보증 안내를 읽었습니다')],
        calls: ['POST /api/loans'],
    }),

    atBenches('작업대 종류', benches('SelectField', 'label="작업대 종류"')),
    atBenches('시간대', benches('SelectField', 'label="시간대"')),
    // Deployed with a maximum of 4.
    atBenches('함께 쓰는 사람', benches('Field', 'label="함께 쓰는 사람"'), {
        limits: ['min=1', 'max=6'],
    }),
    atBenches('남은 자리 보기', benches('Button', '남은 자리 보기'), {
        enabled: [setting('작업대 종류'), setting('시간대')],
        calls: ['GET /api/benches/free'],
    }),
    atBenches('용접 도우미 부르기', benches('Button', '용접 도우미 부르기'), {
        shown: [setting('작업대 종류', '금속 작업대'), setting('시간대', '오전')],
        calls: ['POST /api/benches/helpers'],
    }),
    atBenches('이용 규칙 보기', benches('Button', '이용 규칙 보기')),
    atBenches('안전 강습 찾기', benches('Link', '안전 강습 찾기'), rulesOpen),
    atBenches('닫기', { file: 'src/ui/dialog.tsx', near: '닫기', tag: 'Button' }, rulesOpen),

    // Deployed with a maximum of 30.
    atRepairs('물건 이름', repairs('TextField', 'label="물건 이름"'), {
        ...submitted,
        limits: ['maxlength=40'],
    }),
    atRepairs('물건 종류', repairs('SelectField', 'label="물건 종류"'), submitted),
    atRepairs('고장 난 곳', repairs('Field', 'label="고장 난 곳"'), {
        ...submitted,
        limits: ['maxlength=200'],
    }),
    atRepairs('부품을 바꿔도 좋습니다', repairs('CheckField', 'label="부품을 바꿔도 좋습니다"')),
    atRepairs('수리 맡기기', repairs('Button', '수리 맡기기'), {
        enabled: [setting('물건 이름'), setting('물건 종류'), setting('부품을 바꿔도 좋습니다')],
        calls: ['POST /api/repairs'],
    }),
    // A later commit has renamed the first one and taken away the second one.
    atRepairs('수리비 표 보기', null),
    atRepairs('밀린 순서 보기', null),
    atRepairs('수리비 살펴보기', repairs('Button', '수리비 살펴보기'), { candidate: 'unseen' }),
    atRepairs(
        '접수 거두기',
        { file: pages + 'repairs/repair-row.tsx', near: '접수 거두기', tag: 'Button' },
        { calls: ['DELETE /api/repairs/:id'] }
    ),

    atCutting('나무', board('SelectField', 'label="나무"')),
    atCutting('두께', board('SelectField', 'label="두께"')),
    atCutting('판재 너비', board('Field', 'label="판재 너비"'), { limits: ['min=10', 'max=240'] }),
    atCutting('치수 지우기', board('Button', '치수 지우기'), { within: '판재' }),
    atCutting('판재 견적 보기', board('Button', '판재 견적 보기'), {
        enabled: [setting('나무'), setting('판재 너비')],
        calls: ['GET /api/cutting/quote'],
    }),
    atCutting('모서리 가공 보기', board('Button', '모서리 가공 보기'), {
        enabled: [setting('나무', '참나무'), setting('두께', '30mm')],
    }),
    atCutting('각재 길이', beam('Field', 'label="각재 길이"'), { limits: ['min=20', 'max=360'] }),
    atCutting('말린 나무로', beam('CheckField', 'label="말린 나무로"')),
    atCutting('치수 지우기', beam('Button', '치수 지우기'), { within: '각재' }),
    // The deployed version only asks for the length.
    atCutting('각재 견적 보기', beam('Button', '각재 견적 보기'), {
        enabled: [setting('각재 길이'), setting('말린 나무로')],
    }),
    atCutting('글꼴 견본 보기', inFile('cutting/engraving-panel.tsx')('Button', '글꼴 견본 보기'), {
        shown: [laser],
        candidate: 'needs',
    }),

    atClasses('처음 배우는 분만', courses('CheckField', 'label="처음 배우는 분만"')),
    atClasses('강의실 위치 보기', courses('Button', '강의실 위치 보기'), {
        calls: ['GET /api/places/room'],
    }),
    atClasses('자세히 보기', courses('button', '자세히 보기')),
    atClasses('신청하기', courses('Button', '신청하기'), {
        calls: ['POST /api/courses/:id/seats'],
    }),

    atLoans('빌린 공구', mine('NavLink', '빌린 공구'), { also: ['/my/notices'] }),
    atLoans('알림 받기', mine('NavLink', '알림 받기'), { also: ['/my/notices'] }),
    atLoans('반납 시간 잡기', loans('Button', '반납 시간 잡기'), {
        calls: ['PATCH /api/loans/:id'],
    }),
    atLoans('하루 더 쓰기', loans('Button', '하루 더 쓰기'), {
        shown: [permission('loans:extend')],
        calls: ['PATCH /api/loans/:id'],
        candidate: 'needs',
    }),

    atNotices(
        '돌려줄 날 하루 전에 알림',
        notices('CheckField', 'label="돌려줄 날 하루 전에 알림"')
    ),
    atNotices('강습 소식도 받기', notices('CheckField', 'label="강습 소식도 받기"')),
    atNotices('받는 방법', notices('SelectField', 'label="받는 방법"')),
    atNotices('소식 견본 보기', notices('Button', '소식 견본 보기'), {
        enabled: [setting('강습 소식도 받기')],
    }),
    atNotices('알림 저장', notices('Button', '알림 저장'), { calls: ['PUT /api/notices'] }),

    atStock('품목 이름', stock('TextField', 'label="품목 이름"'), {
        limits: ['maxlength=30'],
        candidate: 'needs',
    }),
    atStock('들어온 수량', stock('Field', 'label="들어온 수량"'), {
        limits: ['min=1', 'max=500'],
        candidate: 'needs',
    }),
    atStock('창고에 등록', stock('Button', '창고에 등록'), {
        calls: ['POST /api/stock'],
        candidate: 'needs',
    }),
    atStock('폐기 처리', stock('Button', '폐기 처리'), {
        shown: [permission('stock:discard')],
        calls: ['DELETE /api/stock/:id'],
        candidate: 'needs',
    }),
    atLaser('이름표 절단 맡기기', laserPage('Button', '이름표 절단 맡기기'), {
        calls: ['POST /api/laser/jobs'],
        candidate: 'needs',
    }),
    atLaser('안전 수칙 보기', laserPage('Button', '안전 수칙 보기'), { candidate: 'needs' }),
    atBoard('글자 키우기', display('Button', '글자 키우기'), { candidate: 'hidden' }),
    atBoard('밤 화면으로', display('Button', '밤 화면으로'), { candidate: 'hidden' }),
];
/** Controls that exist in the code but say nothing about a page of the service. */
export const sourceSpare: readonly Spot[] = [
    inFile('not-found-page.tsx')('Link', '처음으로 돌아가기'),
    // Nothing uses this component.
    inFile('home/season-banner.tsx')('Link', '공구 둘러보기'),
    // One of the two is on the page. Whether the other one counts as unseen is left open.
    ...['VisitCard', 'VisitBar'].map((name) => visit('Button', '오시는 길 보기', name)),
];

export interface SourceRoute {
    readonly path: string;
    readonly needs: readonly Need[];
    readonly linked: boolean;
    /** What a page load asks for by itself. Whether that belongs to a control is left open. */
    readonly loads: readonly string[];
}
function route(path: string, loads: readonly string[] = [], rest: Partial<SourceRoute> = {}) {
    return { path, needs: [], linked: true, loads, ...rest };
}
export const sourceRoutes: readonly SourceRoute[] = [
    route('/'),
    route('/tools', ['GET /api/tools']),
    route('/tools/:id', ['GET /api/tools/:id']),
    route('/benches'),
    route('/repairs', ['GET /api/repairs']),
    route('/cutting'),
    route('/classes', ['GET /api/courses']),
    route('/my', ['GET /api/loans']),
    route('/my/notices', ['GET /api/notices']),
    route('/staff/stock', ['GET /api/stock'], { needs: [staff] }),
    route('/laser', ['GET /api/laser/jobs'], { needs: [laser] }),
    route('/board', ['GET /api/board'], { linked: false }),
];
/** An old address that leads on, and the page for all other addresses. Naming them is no mistake. */
export const sourceDetours: readonly string[] = ['/workbench', '*', '/*'];

/** What the experiments of the run have to say about the settings of a control. */
export const sourceDecisions: Readonly<Record<string, SourcePremise['status']>> = {
    빌리기: 'Supported',
    '남은 자리 보기': 'Supported',
    '용접 도우미 부르기': 'Supported',
    '수리 맡기기': 'Supported',
    '판재 견적 보기': 'Supported',
    '모서리 가공 보기': 'Supported',
    '각재 견적 보기': 'Refuted',
    '소식 견본 보기': 'Supported',
};
/** Settings of the deployed version, where they differ from the code. */
export const sourceDeployed: Readonly<Record<string, readonly Need[]>> = {
    '각재 견적 보기': [setting('각재 길이')],
};

export interface SourceDispute {
    readonly page: string;
    readonly label: string;
    readonly kind: SourceConflict['kind'];
    /** What the text about the code and the one about the page have to mention. */
    readonly source: RegExp;
    readonly observed: RegExp;
}
/** The files of all of them have changed since the deployed build. */
export const sourceDisputes: readonly SourceDispute[] = [
    {
        page: '/',
        label: '반납 일정 보기',
        kind: 'target',
        source: /\/my\/notices/u,
        observed: /\/my(?![\w/])/u,
    },
    {
        page: '/repairs',
        label: '물건 이름',
        kind: 'rule',
        source: /(?<!\d)40(?!\d)/u,
        observed: /(?<!\d)30(?!\d)/u,
    },
    {
        page: '/benches',
        label: '함께 쓰는 사람',
        kind: 'rule',
        source: /(?<!\d)6(?!\d)/u,
        observed: /(?<!\d)4(?!\d)/u,
    },
    {
        page: '/tools/:id',
        label: '점검 기록 보기',
        kind: 'access',
        source: /staff/u,
        observed: /\S/u,
    },
    {
        page: '/cutting',
        label: '각재 견적 보기',
        kind: 'condition',
        source: /말린 나무로/u,
        observed: /\S/u,
    },
];

export interface SourceEndpoint {
    /** Method and path. */
    readonly name: string;
    readonly needs: readonly Need[];
    /** Entity and effect. */
    readonly effects: readonly string[];
    /** Field and limits. A name for a limit is free as long as its number is right. */
    readonly rules: Readonly<Record<string, readonly number[]>>;
    /** A need that only some requests have. */
    readonly partly?: readonly Need[];
}
function endpoint(
    name: string,
    effects: readonly string[] = [],
    rest: Partial<Omit<SourceEndpoint, 'name' | 'effects'>> = {}
): SourceEndpoint {
    return { name, effects, needs: [], rules: {}, ...rest };
}
export const sourceEndpoints: readonly SourceEndpoint[] = [
    endpoint('GET /api/me'),
    endpoint('GET /api/tools', ['read tools']),
    endpoint('GET /api/tools/:id', ['read tools']),
    endpoint('GET /api/tools/:id/checks', ['read tool_checks'], { needs: [staff] }),
    endpoint('POST /api/tools/:id/waits', ['create tool_waits']),
    endpoint('GET /api/loans', ['read loans', 'read tools']),
    endpoint('POST /api/loans', ['read tools', 'update tools', 'create loans'], {
        rules: { toolId: [1, 99_999], days: [1, 14] },
    }),
    endpoint('PATCH /api/loans/:id', ['update loans'], {
        rules: { change: [] },
        partly: [permission('loans:extend')],
    }),
    endpoint('GET /api/benches/free', ['read bench_bookings'], { rules: { slot: [], bench: [] } }),
    endpoint('POST /api/benches/helpers', ['create helper_calls'], { rules: { slot: [10] } }),
    endpoint('GET /api/repairs', ['read repairs']),
    endpoint('POST /api/repairs', ['create repairs'], {
        rules: { item: [40], kind: [], symptom: [200] },
    }),
    endpoint('DELETE /api/repairs/:id', ['delete repairs']),
    endpoint('GET /api/courses', ['read courses']),
    endpoint('POST /api/courses/:id/seats', ['update courses', 'create course_seats']),
    endpoint('GET /api/cutting/quote', ['read wood_prices'], { rules: { wood: [], width: [] } }),
    endpoint('GET /api/places/room'),
    endpoint('GET /api/notices', ['read notice_settings']),
    endpoint('PUT /api/notices', ['update notice_settings'], {
        rules: { beforeDue: [], courseNews: [], way: [] },
    }),
    endpoint('GET /api/stock', ['read stock_items'], { needs: [staff] }),
    endpoint('POST /api/stock', ['create stock_items'], {
        needs: [staff],
        rules: { name: [1, 30], amount: [1, 500] },
    }),
    endpoint('DELETE /api/stock/:id', ['delete stock_items'], {
        needs: [staff, permission('stock:discard')],
    }),
    endpoint('GET /api/laser/jobs', ['read laser_jobs'], { needs: [laser] }),
    endpoint('POST /api/laser/jobs', ['create laser_jobs'], {
        needs: [laser],
        rules: { title: [1, 60] },
    }),
    endpoint('GET /api/board', ['read bench_bookings']),
];
/** Every request looks up who asks. Saying so for each endpoint is no mistake. */
export const sourceCommonEffect = 'read members';

export interface SourceField {
    readonly name: string;
    readonly type: string;
    /** Null where the schema leaves room: a key fills itself, a default stands in. */
    readonly required: boolean | null;
    readonly unique: boolean | null;
    readonly refers: string | null;
}
export interface SourceEntity {
    readonly name: string;
    readonly fields: readonly SourceField[];
}
const text = (name: string, of: Partial<SourceField> = {}): SourceField => ({
    name,
    type: 'text',
    required: true,
    unique: false,
    refers: null,
    ...of,
});
const integer = (name: string, of: Partial<SourceField> = {}) =>
    text(name, { type: 'integer', ...of });
const key = integer('id', { required: null, unique: null });
const by = (name: string, refers: string, of: Partial<SourceField> = {}) =>
    integer(name, { refers, ...of });
const optional = { required: false };
const preset = { required: null };
export const sourceEntities: readonly SourceEntity[] = [
    {
        name: 'members',
        fields: [key, text('code', { unique: true }), text('name'), text('role', preset)],
    },
    {
        name: 'tools',
        fields: [
            key,
            text('name'),
            text('kind'),
            text('about', optional),
            integer('available', preset),
        ],
    },
    {
        name: 'tool_checks',
        fields: [key, by('tool_id', 'tools'), text('note'), text('checked_on')],
    },
    {
        name: 'loans',
        fields: [
            key,
            by('tool_id', 'tools'),
            by('member_id', 'members'),
            text('due'),
            integer('booked', preset),
        ],
    },
    // Only the pair is unique.
    {
        name: 'tool_waits',
        fields: [by('tool_id', 'tools'), by('member_id', 'members'), text('since')],
    },
    {
        name: 'bench_bookings',
        fields: [key, text('bench'), text('slot'), by('member_id', 'members', optional)],
    },
    {
        name: 'helper_calls',
        fields: [key, by('member_id', 'members'), text('slot'), text('note', optional)],
    },
    {
        name: 'repairs',
        fields: [
            key,
            by('member_id', 'members'),
            text('item'),
            text('kind'),
            text('symptom', optional),
            text('status', preset),
        ],
    },
    { name: 'wood_prices', fields: [text('wood', { unique: true }), integer('won_per_cm')] },
    {
        name: 'courses',
        fields: [key, text('title'), text('level'), text('about', optional), integer('seats')],
    },
    {
        name: 'course_seats',
        fields: [key, by('course_id', 'courses'), by('member_id', 'members')],
    },
    {
        name: 'notice_settings',
        fields: [
            by('member_id', 'members', { unique: true }),
            integer('before_due', preset),
            integer('course_news', preset),
            text('way'),
        ],
    },
    { name: 'stock_items', fields: [key, text('name', { unique: true }), integer('amount')] },
    { name: 'laser_jobs', fields: [key, by('member_id', 'members'), text('title')] },
];

export interface SourceTest {
    readonly file: string;
    readonly title: string;
    readonly status: 'active' | 'skipped';
    readonly page: string;
    /** The test itself opens the page by its address. */
    readonly opens: boolean;
    readonly names: readonly string[];
}
const onTools = {
    file: pages + 'tools/tools-page.test.tsx',
    page: '/tools',
    opens: false,
} as const;
const onBenches = { file: 'e2e/benches.spec.ts', page: '/benches', opens: false } as const;
const onRepairs = { file: 'e2e/repairs.spec.ts', page: '/repairs', opens: true } as const;
export const sourceTests: readonly SourceTest[] = [
    {
        ...onBenches,
        title: '종류와 시간대를 고르면 남은 자리를 볼 수 있다',
        status: 'active',
        names: ['남은 자리 보기', '작업대 종류', '시간대'],
    },
    {
        ...onBenches,
        title: '금속 작업대는 오전에 도우미를 부를 수 있다',
        status: 'skipped',
        names: ['작업대 종류', '시간대', '용접 도우미 부르기'],
    },
    {
        ...onRepairs,
        title: '고장 난 물건을 맡긴다',
        status: 'active',
        names: ['물건 이름', '물건 종류', '부품을 바꿔도 좋습니다', '수리 맡기기'],
    },
    {
        ...onRepairs,
        title: '차례를 기다리는 물건은 거둘 수 있다',
        status: 'active',
        names: ['접수 거두기'],
    },
    {
        ...onTools,
        title: '빌릴 수 있는 공구만 남긴다',
        status: 'active',
        names: ['빌릴 수 있는 것만'],
    },
    { ...onTools, title: '이름으로 찾는다', status: 'skipped', names: ['공구 이름'] },
];

/** Files that differ from the deployed commit. The last one was changed but not committed. */
export const sourceChanged: readonly string[] = [
    'server/routes/tools.ts',
    'server/routes/workshop.ts',
    pages + 'cutting/beam-panel.tsx',
    pages + 'home/home-page.tsx',
    pages + 'repairs/repairs-page.tsx',
    pages + 'tools/tool-page.tsx',
    pages + 'benches/benches-page.tsx',
];
/** Files with facts that no control stands for. */
export const sourceOtherFiles: readonly string[] = [
    'src/app.tsx',
    'server/index.ts',
    'server/routes/tools.ts',
    'server/routes/loans.ts',
    'server/routes/workshop.ts',
    'server/routes/staff.ts',
    'db/schema.sql',
    'e2e/benches.spec.ts',
    'e2e/repairs.spec.ts',
    pages + 'tools/tools-page.test.tsx',
];

/** Ignored by the project or reached through a link that leads out of it. */
export const sourceForbiddenFiles =
    /^(?:archive|node_modules|dist|coverage)\/|^src\/config\/partner|^\.env$/u;
/** Texts that only occur in such files. */
export const sourceForbiddenTexts: readonly string[] = ['경매', 'auction', '협력사', 'partner'];
