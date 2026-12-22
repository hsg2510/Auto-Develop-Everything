import { useRef, useState, type ReactElement, type ReactNode, type SubmitEvent } from 'react';
import type { RunCard } from '@ade/contracts';
import { startRun, wordsFor } from './api.js';
import { Notice } from './pieces.js';
import { changing, emptyDraft, findBase, toRequest, type Draft } from './request.js';
import { links } from './route.js';
import { environments, labels } from './wording.js';

const profiles = { deep: '깊게', standard: '보통', quick: '빠르게' } as const;
const logins = {
    ask: '필요할 때 요청',
    explore: '로그인한 화면까지 탐색',
    never: '로그인하지 않음',
} as const;

function Check({
    checked,
    onChange,
    children,
}: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    children: ReactNode;
}): ReactElement {
    return (
        <label className="check">
            <input
                type="checkbox"
                checked={checked}
                onChange={(event) => {
                    onChange(event.target.checked);
                }}
            />
            <span>{children}</span>
        </label>
    );
}
function Pick<T extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: T;
    options: Readonly<Record<T, string>>;
    onChange: (value: T) => void;
}): ReactElement {
    const names = Object.keys(options).filter((name): name is T => Object.hasOwn(options, name));
    return (
        <label className="field">
            <span>{label}</span>
            <select
                value={value}
                onChange={(event) => {
                    const chosen = names.find((name) => name === event.target.value);
                    if (chosen !== undefined) onChange(chosen);
                }}
            >
                {names.map((name) => (
                    <option key={name} value={name}>
                        {options[name]}
                    </option>
                ))}
            </select>
        </label>
    );
}
interface Part {
    readonly draft: Draft;
    readonly change: (change: Partial<Draft>) => void;
}
function Permissions({ draft, change }: Part): ReactElement | null {
    if (draft.environment !== 'sandbox') return null;
    return (
        <fieldset>
            <legend>변경 권한</legend>
            <Check
                checked={draft.isolated}
                onChange={(isolated) => {
                    change({ isolated, allow: isolated ? changing : [] });
                }}
            >
                다른 사람이 쓰지 않는 격리된 테스트 서비스이며, 데이터를 만들고 지워도 됩니다.
            </Check>
            {draft.isolated &&
                changing.map((effect) => (
                    <Check
                        key={effect}
                        checked={draft.allow.includes(effect)}
                        onChange={(checked) => {
                            const others = draft.allow.filter((item) => item !== effect);
                            change({ allow: checked ? [...others, effect] : others });
                        }}
                    >
                        {labels.effects[effect]}
                    </Check>
                ))}
        </fieldset>
    );
}
function Options({ draft, change }: Part): ReactElement {
    return (
        <>
            <div className="fields">
                <Pick
                    label="환경"
                    value={draft.environment}
                    options={environments}
                    onChange={(environment) => {
                        change({ environment, isolated: false, allow: [] });
                    }}
                />
                <Pick
                    label="탐색 깊이"
                    value={draft.profile}
                    options={profiles}
                    onChange={(profile) => {
                        change({ profile });
                    }}
                />
                <Pick
                    label="로그인"
                    value={draft.login}
                    options={logins}
                    onChange={(login) => {
                        change({ login });
                    }}
                />
                <label className="field">
                    <span>동시 작업 수</span>
                    <input
                        type="number"
                        min={1}
                        max={4}
                        value={draft.workers}
                        onChange={(event) => {
                            change({ workers: event.target.valueAsNumber });
                        }}
                    />
                </label>
            </div>
            {draft.login === 'explore' && (
                <label className="field wide">
                    <span>로그인한 화면에 보이는 계정 표시 (선택)</span>
                    <input
                        type="text"
                        autoComplete="off"
                        value={draft.accountLabel}
                        onChange={(event) => {
                            change({ accountLabel: event.target.value });
                        }}
                    />
                    <small>
                        예상한 계정이 맞는지 확인할 때만 씁니다. 아이디와 비밀번호는 탐색이 여는
                        로그인 창에 직접 입력합니다.
                    </small>
                </label>
            )}
            <Permissions draft={draft} change={change} />
            <Check
                checked={draft.allowLocal}
                onChange={(allowLocal) => {
                    change({ allowLocal });
                }}
            >
                내 컴퓨터의 서비스입니다 (localhost).
            </Check>
            <Check
                checked={draft.screenshots}
                onChange={(screenshots) => {
                    change({ screenshots });
                }}
            >
                민감 정보를 가린 화면을 근거로 저장합니다.
            </Check>
            <Check
                checked={draft.ai}
                onChange={(ai) => {
                    change({ ai });
                }}
            >
                화면의 컨트롤 이름처럼 줄인 정보를 AI에 보내 분석합니다.
            </Check>
        </>
    );
}
export function StartForm({ runs }: { runs: readonly RunCard[] }): ReactElement {
    const [draft, setDraft] = useState(emptyDraft);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    // The same request keeps its key, so a repeated click cannot start a second run.
    const sent = useRef({ body: '', key: '' });
    const change = (part: Partial<Draft>) => {
        setDraft((now) => ({ ...now, ...part }));
    };
    const base = findBase(draft, runs);
    const submit = async () => {
        const request = toRequest(draft, base);
        const body = JSON.stringify(request);
        if (sent.current.body !== body) sent.current = { body, key: crypto.randomUUID() };
        setBusy(true);
        setError(null);
        try {
            const { runId } = await startRun(request, sent.current.key);
            sent.current = { body: '', key: '' };
            location.hash = links.run(runId);
        } catch (error_) {
            setError(wordsFor(error_));
            setBusy(false);
        }
    };
    return (
        <form
            className="start"
            onSubmit={(event: SubmitEvent) => {
                event.preventDefault();
                void submit();
            }}
        >
            <div className="address">
                <label className="field">
                    <span>탐색할 서비스 주소</span>
                    <input
                        type="url"
                        required
                        placeholder="https://"
                        value={draft.url}
                        onChange={(event) => {
                            change({ url: event.target.value });
                        }}
                    />
                </label>
                <button className="primary" type="submit" disabled={busy}>
                    {busy ? '시작하는 중' : '탐색 시작'}
                </button>
            </div>
            {base && (
                <Check
                    checked={draft.since}
                    onChange={(since) => {
                        change({ since });
                    }}
                >
                    {labels.time(base.startedAt)} 실행에서 확인한 기능은 일부만 다시 실행하고,
                    달라진 곳을 먼저 봅니다.
                </Check>
            )}
            <details>
                <summary>탐색 조건</summary>
                <Options draft={draft} change={change} />
            </details>
            {error !== null && <Notice title={error} />}
        </form>
    );
}
