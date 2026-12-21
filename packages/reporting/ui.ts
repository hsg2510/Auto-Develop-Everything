import type {
    ReportView,
    FeatureRecord,
    UIState,
    ActionSpec,
    Evidence,
    Level,
} from '@ade/contracts';

/** Portable DOM helpers. The emitted class runs under file:// without dependencies. */
export class ReportUi {
    readonly features = new Map<string, FeatureRecord>();
    readonly states = new Map<string, UIState>();
    readonly actions = new Map<string, ActionSpec>();
    readonly evidence = new Map<string, Evidence>();
    readonly ordinal = new Map<string, number>();
    readonly levels: Record<Level, string> = {
        Discovered: '발견',
        Executed: '실행',
        Observed: '변화 관찰',
        Reproduced: '재현',
        Verified: '검증',
        Inferred: '추론',
    };
    navigate: (tab: string, id: string) => void = () => {
        throw new Error('Navigation unavailable');
    };
    constructor(readonly data: ReportView) {
        for (const [i, f] of data.features.entries()) {
            this.features.set(f.id, f);
            this.ordinal.set(f.id, i + 1);
        }
        for (const [i, s] of data.states.entries()) {
            this.states.set(s.id, s);
            this.ordinal.set(s.id, i + 1);
            for (const a of s.observation.actions) this.actions.set(a.id, a);
        }
        for (const e of data.evidence) this.evidence.set(e.id, e);
    }
    element<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        label = '',
        css = ''
    ): HTMLElementTagNameMap[K] {
        const el = document.createElement(tag);
        el.className = css;
        el.textContent = label;
        return el;
    }
    button(label: string, handle: () => void, css = ''): HTMLButtonElement {
        const button = this.element('button', label, css);
        button.type = 'button';
        button.addEventListener('click', handle);
        return button;
    }
    mark(id: string): string {
        return (
            (this.features.has(id) ? 'F' : 'S') + String(this.ordinal.get(id) ?? 0).padStart(2, '0')
        );
    }
    label(id: string): string {
        const f = this.features.get(id);
        if (f) return f.name;
        const s = this.states.get(id);
        if (!s) return id;
        const { dialogs, headings, title } = s.observation;
        return dialogs.at(-1) ?? headings[0] ?? (title || s.template);
    }
    link(tab: string, id: string): HTMLButtonElement {
        return this.button(
            this.mark(id) + ' · ' + this.label(id),
            () => {
                this.navigate(tab, id);
            },
            'link'
        );
    }
    heading(target: HTMLElement, title: string): void {
        target.append(this.element('h3', title));
    }
    field(target: HTMLElement, title: string, values: readonly string[]): void {
        if (values.length === 0) return;
        const dl = this.element('dl');
        dl.append(this.element('dt', title));
        const dd = this.element('dd');
        for (const text of new Set(values)) dd.append(this.element('div', text));
        dl.append(dd);
        target.append(dl);
    }
    status(f: FeatureRecord): Level {
        const levels: Level[] = ['Verified', 'Reproduced', 'Observed', 'Executed', 'Discovered'];
        return levels.find((l) => f.levels.includes(l)) ?? 'Inferred';
    }
    reason(code: string): string {
        const reasons = new Map(
            Object.entries({
                'external-or-sensitive': '외부 영향 또는 민감 정보',
                'isolation-required': '격리 환경 승인 필요',
                'unsafe-navigation': '위험한 이동',
                'outside-origin': '허용 출처 밖',
                'restore-unavailable': '화면 복원 불가',
                'explicit-submit-present': '제출 버튼이 있어 Enter 생략',
                'depth-limit': '깊이 한도',
                'write-guard': '중복 변경 방지',
                'state-changed': '화면 변경',
                'already-filled': '이미 입력됨',
                'already-selected': '이미 선택됨',
                'blocked-network': '통신 제한',
                'stale-target': '대상 변경',
                disabled: '비활성 상태',
                ambiguous: '대상 중복',
                queued: '실행 대기',
                unstable: '화면 불안정',
                budget: '예산 소진',
            })
        );
        return (
            reasons.get(code) ??
            (code.startsWith('permission-') ? '승인 필요 · ' + code.slice(11) : code)
        );
    }
    action(id: string): string {
        const a = this.actions.get(id);
        if (!a) return id === 'seed' ? '시작 페이지 열기' : id;
        const kinds = {
            click: '클릭',
            hover: '마우스 올리기',
            fill: '입력',
            select: '선택',
            press: '키 입력',
            scroll: '스크롤',
        };
        return [a.name, kinds[a.kind], a.option ?? a.key].filter(Boolean).join(' · ');
    }
    path(target: HTMLElement, path: readonly string[]): void {
        const wrap = this.element('ol', '', 'route');
        wrap.append(this.element('li', '시작'));
        for (const id of path) wrap.append(this.element('li', this.action(id)));
        target.append(wrap);
    }
    proof(id: string, preview: boolean): HTMLElement {
        const e = this.evidence.get(id);
        if (!e || e.missing === true) return this.element('span', '근거 누락 · ' + id, 'warning');
        const a = this.element('a', '', 'proof');
        a.href = e.path;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = e.id + ' · SHA-256 ' + e.sha256;
        const picture = e.kind === 'screenshot';
        if (preview && picture) {
            const image = this.element('img');
            image.alt = '마스킹한 탐색 화면';
            image.loading = 'lazy';
            image.src = e.path;
            a.append(image);
        }
        a.append((picture ? '화면' : '스냅샷') + ' ↗ ' + e.sha256.slice(0, 8));
        return a;
    }
    proofs(target: HTMLElement, ids: readonly string[]): void {
        if (ids.length === 0) return;
        const [first, ...rest] = ids.toSorted(
            (a, b) =>
                Number(this.evidence.get(b)?.kind === 'screenshot') -
                Number(this.evidence.get(a)?.kind === 'screenshot')
        );
        if (first !== undefined) target.append(this.proof(first, true));
        if (rest.length === 0) return;
        const more = this.element('details');
        more.append(this.element('summary', '다른 근거 ' + String(rest.length) + '개'));
        for (const id of rest) more.append(this.proof(id, false));
        target.append(more);
    }
}
