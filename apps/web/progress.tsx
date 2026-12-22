import type { ReactElement } from 'react';
import type { ReportView } from '@ade/contracts';
import { Chip } from './pieces.js';
import { count, labels } from './wording.js';

const RECENT = 40;
function nameActions({ states }: ReportView): ReadonlyMap<string, string> {
    return new Map(
        states.flatMap(({ observation }) =>
            observation.actions.map(({ id, name }) => [id, name] as const)
        )
    );
}
function Attempts({ view }: { view: ReportView }): ReactElement {
    const names = nameActions(view);
    const recent = view.attempts.slice(-RECENT).toReversed();
    return (
        <section>
            <h2>최근 행동</h2>
            <p>
                전체 {count(view.attempts.length)}건 중 최근 {count(recent.length)}건입니다.
            </p>
            <div className="scroll">
                <table>
                    <thead>
                        <tr>
                            <th>시각</th>
                            <th>작업</th>
                            <th>대상</th>
                            <th>영향</th>
                            <th>역할</th>
                            <th>결과</th>
                        </tr>
                    </thead>
                    <tbody>
                        {recent.map((item) => (
                            <tr key={item.id}>
                                <td>{labels.time(item.startedAt)}</td>
                                <td>{labels.tasks[item.kind]}</td>
                                <td>{names.get(item.actionId) ?? '시작 화면'}</td>
                                <td>{labels.effects[item.effect]}</td>
                                <td>{item.role ?? view.scope.role}</td>
                                <td>
                                    {labels.attempts[item.status]}
                                    {item.reason !== null && (
                                        <small>{labels.reason(item.reason)}</small>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
function Plans({ view }: { view: ReportView }): ReactElement | null {
    const plans = view.autonomy?.plans ?? [];
    if (plans.length === 0) return null;
    return (
        <section>
            <h2>시나리오 계획</h2>
            {plans.map(({ id, goal, origin, status, cursor, steps, reason }) => (
                <div className="row" key={id}>
                    <strong>{goal}</strong>
                    <p>
                        {labels.origins[origin]} · {labels.plans[status]} · {count(cursor)}/
                        {count(steps.length)}단계
                        {reason !== null && ' · ' + labels.reason(reason)}
                    </p>
                </div>
            ))}
        </section>
    );
}
function Resources({ view }: { view: ReportView }): ReactElement | null {
    const resources = view.autonomy?.resources ?? [];
    if (resources.length === 0) return null;
    return (
        <section>
            <h2>탐색이 만든 테스트 데이터</h2>
            {resources.map(({ id, kind, marker, cleanup }) => (
                <div className="row" key={id}>
                    <strong>{kind}</strong> <code>{marker}</code>
                    <p>
                        <Chip tone={cleanup.status === 'Cleaned' ? 'good' : 'wait'}>
                            {labels.cleanup[cleanup.status]}
                        </Chip>
                        {cleanup.reason !== null && labels.reason(cleanup.reason)}
                    </p>
                </div>
            ))}
        </section>
    );
}
function Workers({ view }: { view: ReportView }): ReactElement | null {
    const workers = view.autonomy?.workers ?? [];
    if (workers.length === 0) return null;
    return (
        <section>
            <h2>동시 작업</h2>
            <div className="scroll">
                <table>
                    <thead>
                        <tr>
                            <th>작업자</th>
                            <th>역할</th>
                            <th className="number">작업</th>
                            <th className="number">행동</th>
                            <th className="number">새 발견</th>
                            <th>상태</th>
                        </tr>
                    </thead>
                    <tbody>
                        {workers.map((worker, index) => (
                            <tr key={worker.id}>
                                <td>{index + 1}번</td>
                                <td>{worker.roles.join(', ')}</td>
                                <td className="number">{count(worker.tasks)}</td>
                                <td className="number">{count(worker.attempts)}</td>
                                <td className="number">{count(worker.discoveries)}</td>
                                <td>{worker.stoppedAt === null ? '진행 중' : '끝남'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
export function Progress({ view }: { view: ReportView }): ReactElement {
    return (
        <>
            <Attempts view={view} />
            <Plans view={view} />
            <Resources view={view} />
            <Workers view={view} />
        </>
    );
}
/** What was left out, grouped by its reason. Each reason names a limit of this run. */
export function Pending({ view }: { view: ReportView }): ReactElement {
    const names = nameActions(view);
    const groups = [...Map.groupBy(view.pending, ({ reason }) => reason)].toSorted(
        ([, a], [, b]) => b.length - a.length
    );
    if (groups.length === 0) return <p className="empty">남겨 둔 항목이 없습니다.</p>;
    return (
        <>
            {groups.map(([reason, items]) => {
                const targets = [
                    ...new Set(items.map((item) => names.get(item.actionId) ?? '이름 없음')),
                ];
                return (
                    <details className="row" key={reason}>
                        <summary>
                            {labels.reason(reason)} <span>{count(items.length)}건</span>
                        </summary>
                        <p>{targets.join(', ')}</p>
                    </details>
                );
            })}
        </>
    );
}
