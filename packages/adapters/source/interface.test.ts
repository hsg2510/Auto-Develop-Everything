import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FactOf, SourceCatalog, SourceFact } from '@ade/contracts';
import { TypeScriptAnalyzer } from './index.js';

const folders: string[] = [];
afterEach(async () => {
    for (const folder of folders.splice(0)) await rm(folder, { recursive: true });
});
async function analyze(files: Readonly<Record<string, string>>): Promise<SourceCatalog> {
    const root = await mkdtemp(path.join(tmpdir(), 'ade-source-'));
    folders.push(root);
    for (const [name, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, name)), { recursive: true });
        await writeFile(path.join(root, name), text);
    }
    return new TypeScriptAnalyzer(() => 1).analyze({ path: root });
}
function of<K extends SourceFact['kind']>({ facts }: SourceCatalog, kind: K): FactOf<K>[] {
    return facts.filter((fact): fact is FactOf<K> => fact.kind === kind);
}
/** The one control with this name. */
function control(catalog: SourceCatalog, name: string): FactOf<'control'> {
    const found = of(catalog, 'control').filter((fact) => fact.name === name);
    expect(found.map((fact) => fact.name)).toEqual([name]);
    return found[0]!;
}
const needs = (list: FactOf<'control'>['shown']) =>
    list.map(({ kind, name, value, negated }) =>
        [kind, name, ...(value === null ? [] : [value]), ...(negated ? ['not'] : [])].join(':')
    );
const main = (body = '<App />') =>
    `import { createRoot } from 'react-dom/client';\nimport { App } from './app';\ncreateRoot(document.body).render(${body});\n`;

describe('controls', () => {
    it('names controls like a browser', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/app.tsx': `
const LABEL = '보내기';
export function App() {
    const id = useId();
    return <main>
        <h1>안내</h1>
        <button>{LABEL}</button>
        <button aria-label="닫기"><svg /></button>
        <button><strong>새</strong> 계획</button>
        <label htmlFor="title">제목</label><input id="title" maxLength={40} required />
        <label htmlFor={id}>메모</label><textarea id={id} />
        <label>동의 <input type="checkbox" /></label>
        <h2 id="kind">종류</h2>
        <select aria-labelledby="kind"><option value="a">가</option></select>
        <input placeholder="검색어" type="search" />
        <input type="hidden" name="token" />
        <a href="/help">도움말</a>
        <a>주소 없는 글</a>
        <div onClick={() => {}}>그냥 상자</div>
    </main>;
}`,
        });
        expect(
            of(catalog, 'control').map(({ role, name, rules }) => [role, name, ...rules])
        ).toEqual([
            ['button', '보내기'],
            ['button', '닫기'],
            ['button', '새 계획'],
            ['textbox', '제목', 'required', 'maxlength=40'],
            ['textbox', '메모'],
            ['checkbox', '동의'],
            ['combobox', '종류'],
            ['textbox', '검색어'],
            ['link', '도움말'],
        ]);
        expect(control(catalog, '도움말').opens).toBe('/help');
        expect(of(catalog, 'route').map(({ path: page }) => page)).toEqual(['/']);
        expect(control(catalog, '제목').pages).toEqual(['/']);
    });
    it('finds the place where a shared component is used', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/ui.tsx': `
export function Button({ children, tone = 'plain', ...rest }) {
    return <button className={tone} {...rest}>{children}</button>;
}
export const Field = ({ label, onChange, ...input }) => (
    <label><span>{label}</span><input {...input} onChange={(event) => onChange(event.target.value)} /></label>
);`,
            'src/app.tsx': `
import { Button, Field } from './ui';
export function App() {
    const [title, setTitle] = useState('');
    return <form>
        <Field label="제목" value={title} onChange={setTitle} maxLength={20} />
        <Button type="button" disabled={title.trim() === ''}>저장</Button>
    </form>;
}`,
        });
        expect(control(catalog, '저장')).toMatchObject({
            place: { file: 'src/app.tsx', line: 7, symbol: 'App' },
            enabled: [{ kind: 'setting', name: '제목', value: null, negated: false }],
        });
        expect(control(catalog, '제목')).toMatchObject({
            place: { file: 'src/app.tsx', line: 6 },
            rules: ['maxlength=20'],
        });
    });
    it('names a field by the label that another component puts around it', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/app.tsx': `
const Field = ({ label, hint, children }) => (
    <label><span>{label}</span>{' '}{children}{hint && <small>{hint}</small>}</label>
);
const Text = ({ label, ...rest }) => <Field label={label}><input {...rest} /></Field>;
export function App() {
    return <main>
        <Field label="제목"><input maxLength={40} /></Field>
        <Text label="메모" />
        <label>동의 <input type="checkbox" /></label>
    </main>;
}`,
        });
        expect(
            of(catalog, 'control').map(({ role, name, place }) => [role, name, place.line])
        ).toEqual([
            ['textbox', '제목', 8],
            ['textbox', '메모', 9],
            ['checkbox', '동의', 10],
        ]);
    });
    it('knows what has to be opened first', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/app.tsx': `
export const App = () => <main>
    <details><summary>더 보기</summary><button>내보내기</button></details>
    <details open><summary>설명</summary><button>복사</button></details>
</main>;`,
        });
        expect(needs(control(catalog, '더 보기').shown)).toEqual([]);
        expect(needs(control(catalog, '내보내기').shown)).toEqual(['control:더 보기']);
        expect(needs(control(catalog, '복사').shown)).toEqual([]);
    });
    it('splits a name that depends on a condition and ignores one of a short moment', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/app.tsx': `
export function App() {
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const plans = usePlans();
    return <section aria-label="계획">
        <button onClick={() => setOpen((value) => !value)}>{open ? '접기' : '펼치기'}</button>
        <button disabled={saving}>{saving ? '저장 중…' : '저장'}</button>
        {plans.map((plan) => <button key={plan.id}>{plan.title} 삭제</button>)}
    </section>;
}`,
        });
        const names = of(catalog, 'control').map(({ name, region }) => [name, ...region]);
        expect(names).toEqual([
            ['접기', '계획'],
            ['펼치기', '계획'],
            ['저장', '계획'],
            ['{} 삭제', '계획'],
        ]);
        expect(needs(control(catalog, '저장').enabled)).toEqual([]);
        expect(needs(control(catalog, '{} 삭제').shown)).toEqual(['data:plans']);
    });
});

describe('needs', () => {
    it('follows settings through forms, hooks and derived values', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/kinds.ts': `export const KINDS = [{ value: 'solo', label: '개인' }, { value: 'group', label: '단체' }];`,
            'src/use-form.ts': `
export function useForm(initial) {
    const [values, setValues] = useState(initial);
    const set = (name, value) => setValues((old) => ({ ...old, [name]: value }));
    return { values, set, bind: (name) => ({ value: values[name], onChange: (event) => set(name, event.target.value) }) };
}`,
            'src/app.tsx': `
import { KINDS } from './kinds';
import { useForm } from './use-form';
export function App() {
    const form = useForm({ kind: 'solo', seats: '', pay: 'card' });
    const [agreed, setAgreed] = useState(false);
    const { kind, seats } = form.values;
    const ready = kind === 'group' && seats !== '' && agreed;
    return <form>
        <label htmlFor="kind">종류</label>
        <select id="kind" {...form.bind('kind')}>
            {KINDS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label htmlFor="seats">인원</label><input id="seats" {...form.bind('seats')} />
        <label><input type="radio" name="pay" value="card" onChange={() => form.set('pay', 'card')} /> 카드</label>
        <label><input type="radio" name="pay" value="cash" onChange={() => form.set('pay', 'cash')} /> 현금</label>
        <label><input type="checkbox" checked={agreed} onChange={() => setAgreed(!agreed)} /> 동의</label>
        <button disabled={!ready}>신청</button>
        {form.values.pay === 'cash' && <button type="button">영수증</button>}
    </form>;
}`,
        });
        expect(needs(control(catalog, '신청').enabled)).toEqual([
            'setting:종류:단체',
            'setting:인원',
            'setting:동의',
        ]);
        expect(needs(control(catalog, '영수증').shown)).toEqual(['setting:현금']);
    });
    it('reads reducers and functions that check something', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/app.tsx': `
function reducer(state, action) {
    switch (action.type) {
        case 'size': return { ...state, size: action.value };
        case 'note': return { ...state, note: action.value };
        default: return state;
    }
}
function complete(draft) {
    if (draft.size !== 'large') return false;
    return draft.note.length >= 3;
}
export function App() {
    const [draft, dispatch] = useReducer(reducer, { size: 'small', note: '' });
    return <>
        <select aria-label="크기" onChange={(e) => dispatch({ type: 'size', value: e.target.value })}>
            <option value="small">작게</option><option value="large">크게</option>
        </select>
        <input aria-label="쪽지" onChange={(e) => dispatch({ type: 'note', value: e.target.value })} />
        <button disabled={!complete(draft)}>주문</button>
    </>;
}`,
        });
        expect(needs(control(catalog, '주문').enabled)).toEqual([
            'setting:크기:크게',
            'setting:쪽지',
        ]);
    });
    it('tells roles, permissions, flags and sessions apart', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/flags.ts': `export const flags = { export: false };`,
            'src/session.tsx': `
export const SessionContext = createContext(null);
export function useSession() { return useContext(SessionContext); }
export function SessionProvider({ children }) {
    const [user, setUser] = useState(null);
    useEffect(() => { fetch('/api/me').then((r) => r.json()).then(setUser); }, []);
    const can = (permission) => user?.permissions.includes(permission);
    return <SessionContext.Provider value={{ user, can }}>{children}</SessionContext.Provider>;
}`,
            'src/app.tsx': `
import { SessionProvider, useSession } from './session';
import { flags } from './flags';
function Tools() {
    const { user, can } = useSession();
    const editor = ['editor', 'admin'].includes(user?.role);
    return <>
        {user && <button>내 정보</button>}
        {!user && <a href="/login">들어가기</a>}
        {user?.role === 'admin' && <button>정리</button>}
        {editor && <button>고치기</button>}
        {can('plans:write') && <button>쓰기</button>}
        {flags.export && <button>내보내기</button>}
    </>;
}
export function App() { return <SessionProvider><Tools /></SessionProvider>; }`,
        });
        const all = of(catalog, 'control').map(({ name, shown }) => [name, ...needs(shown)]);
        expect(all).toEqual([
            ['내 정보', 'session:user'],
            ['들어가기', 'session:user:not'],
            ['정리', 'role:admin'],
            ['고치기', 'role:editor | admin'],
            ['쓰기', 'permission:plans:write'],
            ['내보내기', 'flag:export'],
        ]);
    });
    it('names the control that has to be used first', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/app.tsx': `
const TABS = [{ id: 'list', label: '목록' }, { id: 'files', label: '파일' }];
export function App() {
    const [tab, setTab] = useState('list');
    const [open, setOpen] = useState(false);
    return <>
        {TABS.map((item) => <button role="tab" key={item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
        {tab === 'list' && <button>새로 고침</button>}
        {tab === 'files' && <button>올리기</button>}
        <button onClick={() => setOpen(true)}>새 계획</button>
        {open && <div role="dialog" aria-label="계획 만들기"><button onClick={() => setOpen(false)}>취소</button></div>}
    </>;
}`,
        });
        expect(needs(control(catalog, '새로 고침').shown)).toEqual([]);
        expect(needs(control(catalog, '올리기').shown)).toEqual(['control:파일']);
        expect(control(catalog, '취소')).toMatchObject({
            region: ['계획 만들기'],
            shown: [{ kind: 'control', name: '새 계획', value: null, negated: false }],
        });
    });
});

describe('effects', () => {
    it('finds the request behind functions and classes', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/api.ts': `
export const send = (method: string, path: string, body?: unknown) =>
    fetch('/api' + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
export const ask = (method: string, path: string) => fetch(new Request('/api' + path, { method }));
class Api {
    constructor(private readonly base: string) {}
    remove(path: string) { return this.#run('DELETE', path); }
    async #run(method: string, path: string) { return fetch(this.base + path, { method }); }
}
export const api = new Api('/api');`,
            'src/app.tsx': `
import { api, ask, send } from './api';
export const App = () => <main>
    <button onClick={() => send('POST', '/plans', {})}>만들기</button>
    <button onClick={() => ask('PUT', '/plans/1')}>고치기</button>
    <button onClick={() => void api.remove('/plans/1')}>지우기</button>
</main>;`,
        });
        const calls = of(catalog, 'control').map(({ name, calls: [call] }) => [
            name,
            call?.method,
            call?.path,
        ]);
        expect(calls).toEqual([
            ['만들기', 'POST', '/api/plans'],
            ['고치기', 'PUT', '/api/plans/1'],
            ['지우기', 'DELETE', '/api/plans/1'],
        ]);
    });
    it('follows handlers to requests and addresses', async () => {
        const catalog = await analyze({
            'src/main.tsx': main(),
            'src/api.ts': `
const BASE = '/api';
async function send(method, path, body) {
    const response = await fetch(BASE + path, { method, body: JSON.stringify(body) });
    if (!response.ok) throw new Error('failed');
    return response.json();
}
export const api = { save: (id, plan) => send('PUT', \`/plans/\${id}\`, plan), list: () => send('GET', '/plans?limit=10') };
export class Client { constructor(private base: string) {} remove(id) { return fetch(\`\${this.base}/\${id}\`, { method: 'DELETE' }); } }
export const http = axios.create({ baseURL: '/v2' });`,
            'src/app.tsx': `
import { api, Client, http } from './api';
const client = new Client('/api/notes');
export function App() {
    const navigate = useNavigate();
    const { id } = useParams();
    const [plan, setPlan] = useState({ title: '' });
    async function save(event) {
        event.preventDefault();
        await api.save(id, plan);
        navigate(\`/plans/\${id}\`);
    }
    const remove = useMutation({ mutationFn: (note) => client.remove(note), onSuccess: () => navigate('/notes') });
    return <>
        <form onSubmit={save}><button>저장</button><button type="button" onClick={() => api.list()}>다시 읽기</button></form>
        <button onClick={() => remove.mutate(plan.note)}>삭제</button>
        <button onClick={() => http.post('/print', plan)}>인쇄</button>
        <button onClick={() => { window.location.href = '/bye'; }}>나가기</button>
        <a href="https://other.example/x">다른 곳</a>
    </>;
}`,
        });
        const all = of(catalog, 'control').map(({ name, opens, calls }) => [
            name,
            opens,
            ...calls.map((call) => call.method + ' ' + call.path),
        ]);
        expect(all).toEqual([
            ['저장', '/plans/{}', 'PUT /api/plans/{}'],
            ['다시 읽기', null, 'GET /api/plans'],
            ['삭제', '/notes', 'DELETE /api/notes/{}'],
            ['인쇄', null, 'POST /v2/print'],
            ['나가기', '/bye'],
            ['다른 곳', null],
        ]);
    });
});

const summary = (catalog: SourceCatalog) =>
    of(catalog, 'route').map(({ path: page, needs: asked, linked }) => [
        page,
        linked,
        ...needs(asked),
    ]);
describe('routes', () => {
    const pages = {
        'src/pages.tsx': `
export const Home = () => <a href="/plans">계획</a>;
export function Plans() { return <a href="/plans/3">자세히</a>; }
export function Plan() { const { id } = useParams(); return <button>고치기</button>; }
export function Admin() { return <button>모두 지우기</button>; }
export function Hidden() { return <button>비밀 단추</button>; }
export function NotFound() { return <p>없음</p>; }`,
    };
    it('reads nested routes, layouts and guards', async () => {
        const catalog = await analyze({
            ...pages,
            'src/main.tsx': main('<BrowserRouter><App /></BrowserRouter>'),
            'src/app.tsx': `
import * as pages from './pages';
const Lazy = lazy(() => import('./pages').then((m) => ({ default: m.Hidden })));
function Shell() { return <><nav aria-label="메뉴"><NavLink to="/plans">계획 목록</NavLink></nav><Outlet /></>; }
function RequireRole({ role, children }) {
    const { user, loading } = useSession();
    if (loading) return <Spinner />;
    if (!user) return <Navigate to="/login" />;
    if (user.role !== role) return <p>권한 없음</p>;
    return children;
}
export function App() {
    return <Routes>
        <Route path="/" element={<Shell />}>
            <Route index element={<pages.Home />} />
            <Route path="plans">
                <Route index element={<pages.Plans />} />
                <Route path=":id" element={<pages.Plan />} />
            </Route>
            <Route path="admin" element={<RequireRole role="admin"><pages.Admin /></RequireRole>} />
        </Route>
        <Route path="/lab" element={<Suspense fallback={null}><Lazy /></Suspense>} />
        <Route path="/old" element={<Navigate to="/plans" replace />} />
    </Routes>;
}`,
        });
        expect(summary(catalog)).toEqual([
            ['/', false],
            ['/plans', true],
            ['/plans/:id', true],
            ['/admin', false, 'session:user', 'role:admin'],
            ['/lab', false],
        ]);
        expect(control(catalog, '계획 목록').pages).toEqual([
            '/',
            '/plans',
            '/plans/:id',
            '/admin',
        ]);
        expect(control(catalog, '모두 지우기')).toMatchObject({ pages: ['/admin'], shown: [] });
        expect(control(catalog, '비밀 단추').pages).toEqual(['/lab']);
    });
    it('reads tables of records', async () => {
        const catalog = await analyze({
            ...pages,
            'src/main.tsx': `
import { Home, Plans, Admin } from './pages';
const router = createBrowserRouter([
    { path: '/', element: <Layout />, children: [{ index: true, Component: Home }, { path: 'plans', element: <Plans /> }] },
    { path: '/admin', element: <Admin />, roles: ['admin'] },
]);
function Layout() { return <><a href="/">처음</a><Outlet /></>; }
createRoot(document.body).render(<RouterProvider router={router} />);`,
        });
        expect(summary(catalog)).toEqual([
            ['/', true],
            ['/plans', true],
            ['/admin', false, 'role:admin'],
        ]);
    });
    it('reads routers that a project wrote by hand', async () => {
        const catalog = await analyze({
            ...pages,
            'src/main.tsx': main(),
            'src/app.tsx': `
import { Home, Plans, Admin } from './pages';
export function App() {
    const path = usePath();
    return <><a href="/">처음</a><Page path={path} /></>;
}
function Page({ path }) {
    if (path === '/plans') return <Plans />;
    switch (path) { case '/admin': return <Admin />; }
    return path === '/' ? <Home /> : null;
}`,
        });
        expect(summary(catalog)).toEqual([
            ['/plans', true],
            ['/admin', false],
            ['/', true],
        ]);
        expect(control(catalog, '처음').pages).toEqual(['/plans', '/admin', '/']);
    });
    it('reads frameworks that route by files', async () => {
        const catalog = await analyze({
            'app/layout.tsx': `export default function Layout({ children }) { return <html><body><a href="/plans">계획</a>{children}</body></html>; }`,
            'app/page.tsx': `export default function Page() { return <button>시작</button>; }`,
            'app/(main)/plans/[id]/page.tsx': `export default function Page({ params }) { return <button>고치기</button>; }`,
            'app/plans/page.tsx': `const Page = () => <button>새 계획</button>;\nexport default Page;`,
        });
        expect(summary(catalog)).toEqual([
            ['/plans/:id', false],
            ['/', false],
            ['/plans', true],
        ]);
        expect(control(catalog, '계획').pages.toSorted()).toEqual(['/', '/plans', '/plans/:id']);
    });
});
