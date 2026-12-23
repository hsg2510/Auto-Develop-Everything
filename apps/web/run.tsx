import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { Decision, InterventionRecord, OrderName, RunCard } from '@ade/contracts';
import { answerRequest, listRuns, orderRun, saveReport, wordsFor } from './api.js';
import { FeatureList } from './features.js';
import { RunFeed, type FeedState } from './feed.js';
import { PageGraph } from './graph.js';
import { InsightView } from './insight.js';
import { SourceTab } from './source.js';
import { Chip, Choices, Notice, Tile, useLoaded } from './pieces.js';
import { Pending, Progress } from './progress.js';
import { comparable } from './request.js';
import { links } from './route.js';
import {
    answers,
    answersFor,
    count,
    environments,
    isAnswered,
    labels,
    wordStatus,
} from './wording.js';

/** Runs one request at a time and keeps its failure visible. */
function useTask(done: () => void) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const start = (work: () => Promise<void>) => {
        setBusy(true);
        setError(null);
        work()
            .then(done, (error_: unknown) => {
                setError(wordsFor(error_));
            })
            .finally(() => {
                setBusy(false);
            });
    };
    return { busy, error, start };
}
function ordersFor({ status, active }: RunCard): readonly OrderName[] {
    switch (status) {
        case 'Running': {
            return ['pause', 'cancel'];
        }
        case 'Waiting': {
            // A live process continues by itself once the request is answered.
            return active ? ['pause', 'cancel'] : ['resume', 'cancel'];
        }
        case 'Paused':
        case 'Interrupted': {
            return ['resume', 'cancel'];
        }
        case 'Finished':
        case 'Unsupported': {
            return [];
        }
    }
}
const orders: Readonly<Record<OrderName, string>> = {
    pause: '일시정지',
    resume: '이어서 탐색',
    cancel: '탐색 끝내기',
};
function Controls({ run, onDone }: { run: RunCard; onDone: () => void }): ReactElement {
    const { busy, error, start } = useTask(onDone);
    // Orders are carried out in the background. Until then the same button must not repeat them.
    const [asked, setAsked] = useState<string | null>(null);
    const waiting = asked === run.status + String(run.active);
    const [ending, setEnding] = useState(false);
    const give = (order: OrderName) => {
        setEnding(false);
        start(async () => {
            await orderRun(run, order);
            setAsked(run.status + String(run.active));
        });
    };
    return (
        <div className="controls">
            {ordersFor(run).map((order) => (
                <button
                    key={order}
                    type="button"
                    className={order === 'resume' ? 'primary' : ''}
                    disabled={busy || waiting}
                    onClick={() => {
                        if (order === 'cancel') setEnding(true);
                        else give(order);
                    }}
                >
                    {orders[order]}
                </button>
            ))}
            <button
                type="button"
                disabled={busy}
                onClick={() => {
                    start(async () => saveReport(run.runId, 'html'));
                }}
            >
                보고서 저장
            </button>
            {waiting && <small>요청을 처리하는 중입니다.</small>}
            {isAnswered(run) && !waiting && (
                <small>요청이 모두 처리됐습니다. 이어서 탐색하면 막혔던 기능을 확인합니다.</small>
            )}
            {ending && !waiting && (
                <Notice title="이 탐색을 끝낼까요?">
                    <p>
                        찾은 내용은 남지만 이어서 탐색할 수 없습니다. 탐색이 만든 테스트 데이터도
                        지우지 않습니다.
                    </p>
                    <div className="controls">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                give('cancel');
                            }}
                        >
                            끝내기
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setEnding(false);
                            }}
                        >
                            계속 두기
                        </button>
                    </div>
                </Notice>
            )}
            {error !== null && <Notice title={error} />}
        </div>
    );
}
function Request({
    item,
    runId,
    onDone,
}: {
    item: InterventionRecord;
    runId: string;
    onDone: () => void;
}): ReactElement {
    const { busy, error, start } = useTask(onDone);
    const answer = (decision: Decision) => {
        start(async () => answerRequest(item.id, { runId, decision }));
    };
    const checking = item.status === 'Submitted' || item.status === 'Rechecking';
    return (
        <div className="request">
            <div>
                <strong>{labels.kinds[item.kind]}</strong>
                <Chip tone={item.status === 'Deferred' ? 'plain' : 'wait'}>
                    {labels.requests[item.status]}
                </Chip>
            </div>
            <p>{item.reason}</p>
            <p>{item.guide}</p>
            <small>
                막힌 기능 {count(item.affected.length)}건 · {item.recheck}
            </small>
            <div className="controls">
                {answersFor(item.kind, ['permission', 'payment'].includes(item.condition.type)).map(
                    (decision) => (
                        <button
                            key={decision}
                            type="button"
                            disabled={busy || checking}
                            onClick={() => {
                                answer(decision);
                            }}
                        >
                            {answers[decision]}
                        </button>
                    )
                )}
            </div>
            {error !== null && <Notice title={error} />}
        </div>
    );
}
function Requests({
    state,
    onDone,
}: {
    state: FeedState;
    onDone: () => void;
}): ReactElement | null {
    const open = state.requests.filter(
        ({ status }) => status !== 'Resolved' && status !== 'Cancelled'
    );
    const { run } = state;
    if (open.length === 0 || !run) return null;
    return (
        <section className="requests">
            <h2>사용자가 해야 할 일</h2>
            {open.map((item) => (
                <Request key={item.id} item={item} runId={run.runId} onDone={onDone} />
            ))}
        </section>
    );
}
function share(value: number, max: number): number {
    return max === 0 ? 0 : value / max;
}
function Metrics({ run }: { run: RunCard }): ReactElement {
    const { used, aiCalls, activeMs, limits } = run;
    return (
        <div className="metrics">
            <Tile name="기능" value={count(run.features)} note="확인한 기능" />
            <Tile name="화면 상태" value={count(run.states)} note="서로 다른 상태" />
            <Tile
                name="행동"
                value={count(used)}
                limit={share(used, limits.maxActions)}
                note={`한도 ${count(limits.maxActions)}회`}
            />
            <Tile
                name="활성 시간"
                value={labels.duration(activeMs)}
                limit={share(activeMs, limits.maxDurationMs)}
                note={`한도 ${labels.duration(limits.maxDurationMs)}`}
            />
            <Tile
                name="AI 호출"
                value={count(aiCalls)}
                limit={share(aiCalls, limits.maxAi)}
                note={`한도 ${count(limits.maxAi)}회`}
            />
        </div>
    );
}
const connections: Readonly<Record<FeedState['link'], string>> = {
    connecting: '연결하는 중',
    live: '실시간으로 갱신 중',
    lost: '연결이 끊겨 다시 연결하는 중',
    ended: '끝난 실행',
    refused: '연결할 수 없음',
};
const tabs = ['features', 'map', 'insight', 'source', 'progress', 'pending'] as const;
type Tab = (typeof tabs)[number];

function Contents({ state }: { state: FeedState }): ReactElement | null {
    const [tab, setTab] = useState<Tab>('features');
    const { view } = state;
    if (!view) return state.error === null ? <p className="empty">불러오는 중입니다.</p> : null;
    const names: Readonly<Record<Tab, string>> = {
        features: '기능',
        map: '화면 지도',
        insight: '심층 분석',
        source: '소스',
        progress: '진행 기록',
        pending: '남긴 항목',
    };
    // Only a run that was given the project of the service has something to show there.
    const shown = tabs.filter((value) => value !== 'source' || view.source !== undefined);
    const items = shown.map((value) => ({
        value,
        text: names[value],
        ...(value === 'features' ? { count: view.features.length } : {}),
        ...(value === 'pending' ? { count: view.pending.length } : {}),
    }));
    return (
        <>
            <nav>
                <Choices label="보기" value={tab} onChange={setTab} items={items} />
            </nav>
            {tab === 'features' && <FeatureList view={view} />}
            {tab === 'map' && <PageGraph view={view} />}
            {tab === 'insight' && <InsightView view={view} />}
            {tab === 'source' && view.source && <SourceTab source={view.source} view={view} />}
            {tab === 'progress' && <Progress view={view} />}
            {tab === 'pending' && <Pending view={view} />}
        </>
    );
}
function CompareLink({ run }: { run: RunCard }): ReactElement | null {
    const { data } = useLoaded(async (signal) => listRuns(signal), [run.runId]);
    const { serviceId, runId, baselineRunId } = run;
    if (baselineRunId !== null)
        return <a href={links.compare(serviceId, runId, baselineRunId)}>기준 실행과 비교</a>;
    if (!data || !comparable(run, data)) return null;
    return <a href={links.compare(serviceId, runId)}>이전 실행과 비교</a>;
}
function Heading({ run, link }: { run: RunCard; link: FeedState['link'] }): ReactElement {
    const { text, tone } = wordStatus(run);
    return (
        <>
            <h1>{run.url}</h1>
            <p className="meta">
                <Chip tone={tone}>{text}</Chip>
                <span className={'link-state ' + link} role="status">
                    {connections[link]}
                </span>
                <span>{environments[run.environment]}</span>
                <span>{labels.time(run.startedAt)} 시작</span>
                <CompareLink run={run} />
            </p>
        </>
    );
}
export function RunPage({ runId }: { runId: string }): ReactElement {
    const feed = useMemo(() => new RunFeed(runId), [runId]);
    useEffect(() => feed.open(), [feed]);
    const state = useSyncExternalStore(feed.subscribe, feed.snapshot);
    const { run, link, error, problem } = state;
    const refresh = () => {
        feed.refresh();
    };
    return (
        <>
            <div className="title">
                <a href={links.runs}>탐색 실행 목록</a>
                {run && <Heading run={run} link={link} />}
            </div>
            {error !== null && <Notice title={error} />}
            {problem && <Notice title={'마지막 요청을 처리하지 못했습니다. ' + problem.message} />}
            {run && (
                <>
                    <Controls run={run} onDone={refresh} />
                    <Metrics run={run} />
                    <Requests state={state} onDone={refresh} />
                </>
            )}
            <Contents state={state} />
        </>
    );
}
