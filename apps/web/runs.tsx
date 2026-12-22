import { useEffect, useState, type ReactElement } from 'react';
import type { RunCard } from '@ade/contracts';
import { listRuns, Refusal, wordsFor } from './api.js';
import { isClosed, pause } from './feed.js';
import { Chip, Notice } from './pieces.js';
import { comparable } from './request.js';
import { links } from './route.js';
import { StartForm } from './start.js';
import { count, environments, labels, wordStatus } from './wording.js';

const POLL_MS = 2500;
interface Listing {
    readonly runs: readonly RunCard[] | null;
    readonly error: string | null;
}
function useRuns(): Listing {
    const [listing, setListing] = useState<Listing>({ runs: null, error: null });
    useEffect(() => {
        const abort = new AbortController();
        const { signal } = abort;
        const poll = async () => {
            while (!isClosed(signal)) {
                try {
                    setListing({ runs: await listRuns(signal), error: null });
                } catch (error) {
                    if (isClosed(signal)) return;
                    setListing(({ runs }) => ({ runs, error: wordsFor(error) }));
                    if (error instanceof Refusal && !error.retryable) return;
                }
                await pause(POLL_MS, signal);
            }
        };
        void poll();
        return () => {
            abort.abort();
        };
    }, []);
    return listing;
}
function Row({ run, runs }: { run: RunCard; runs: readonly RunCard[] }): ReactElement {
    const { text, tone } = wordStatus(run);
    return (
        <tr>
            <td>
                <a href={links.run(run.runId)}>{labels.time(run.startedAt)}</a>
                <small>{run.baselineRunId === null ? '전체 탐색' : '변경 확인 탐색'}</small>
            </td>
            <td>
                <Chip tone={tone}>{text}</Chip>
                {run.openRequests > 0 && <Chip tone="wait">요청 {count(run.openRequests)}건</Chip>}
            </td>
            <td className="number">{count(run.features)}</td>
            <td className="number">{count(run.states)}</td>
            <td className="number">{count(run.used)}</td>
            <td className="number">{labels.duration(run.activeMs)}</td>
            <td>
                {comparable(run, runs) && (
                    <a href={links.compare(run.serviceId, run.runId)}>이전 실행과 비교</a>
                )}
            </td>
        </tr>
    );
}
function Service({ runs }: { runs: readonly RunCard[] }): ReactElement | null {
    const [latest] = runs;
    if (!latest) return null;
    return (
        <section className="service">
            <h2>{latest.origin}</h2>
            <p>
                {environments[latest.environment]} · <code>{latest.serviceId}</code>
            </p>
            <div className="scroll">
                <table>
                    <thead>
                        <tr>
                            <th>시작</th>
                            <th>상태</th>
                            <th className="number">기능</th>
                            <th className="number">화면 상태</th>
                            <th className="number">행동</th>
                            <th className="number">활성 시간</th>
                            <th>비교</th>
                        </tr>
                    </thead>
                    <tbody>
                        {runs.map((run) => (
                            <Row key={run.runId} run={run} runs={runs} />
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
export function RunsPage(): ReactElement {
    const { runs, error } = useRuns();
    const services = Map.groupBy(runs ?? [], ({ serviceId }) => serviceId);
    return (
        <>
            <div className="title">
                <h1>탐색 실행</h1>
            </div>
            {error !== null && <Notice title={error} />}
            {runs !== null && <StartForm runs={runs} />}
            {runs?.length === 0 && (
                <p className="empty">
                    아직 실행이 없습니다. 위에서 서비스 주소를 입력해 첫 탐색을 시작하세요.
                </p>
            )}
            {[...services].map(([serviceId, items]) => (
                <Service key={serviceId} runs={items} />
            ))}
        </>
    );
}
