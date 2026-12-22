import { useState, type ReactElement } from 'react';
import type { ChangeItem, ChangeStatus, Comparison, RunCard } from '@ade/contracts';
import { compare, listRuns } from './api.js';
import { Chip, Choices, Notice, useLoaded } from './pieces.js';
import { links } from './route.js';
import * as wording from './wording.js';

const { aspects, blockers, changes, count, labels, limitations, wordReasons } = wording;
const order: readonly ChangeStatus[] = [
    'Modified',
    'Added',
    'NotObserved',
    'Reappeared',
    'Unconfirmed',
    'Unchanged',
];
const all = '';

function Versions({
    serviceId,
    head,
    base,
}: {
    serviceId: string;
    head: string;
    base: string | undefined;
}): ReactElement | null {
    const { data } = useLoaded(async (signal) => listRuns(signal), []);
    const runs = (data ?? []).filter((run) => run.serviceId === serviceId);
    if (runs.length === 0) return null;
    const choose = (name: string, value: string, onChange: (runId: string) => void) => (
        <label className="field">
            <span>{name}</span>
            <select
                value={value}
                onChange={(event) => {
                    onChange(event.target.value);
                }}
            >
                {runs.map((run: RunCard) => (
                    <option key={run.runId} value={run.runId}>
                        {labels.time(run.startedAt)} · 기능 {count(run.features)}개
                    </option>
                ))}
            </select>
        </label>
    );
    return (
        <div className="fields">
            {choose('이전 실행', base ?? '', (runId) => {
                location.hash = links.compare(serviceId, head, runId);
            })}
            {choose('이번 실행', head, (runId) => {
                location.hash = links.compare(serviceId, runId, base);
            })}
        </div>
    );
}
const explored = {
    both: '두 실행 모두 탐색',
    base: '이전 실행만 탐색',
    head: '이번 실행만 탐색',
} as const;
function Roles({ data }: { data: Comparison }): ReactElement {
    return (
        <section>
            <h2>역할별 기능 수</h2>
            <div className="scroll">
                <table>
                    <thead>
                        <tr>
                            <th>역할</th>
                            <th>탐색 범위</th>
                            <th className="number">두 실행 모두</th>
                            <th className="number">이전에만</th>
                            <th className="number">이번에만</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.roles.map((item) => (
                            <tr key={item.role}>
                                <td>{item.role}</td>
                                <td>{explored[item.explored]}</td>
                                <td className="number">{count(item.both)}</td>
                                <td className="number">{count(item.base)}</td>
                                <td className="number">{count(item.head)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
const seen = { both: '두 실행 모두', base: '이전에만', head: '이번에만' } as const;
function Change({ item }: { item: ChangeItem }): ReactElement {
    const { text, tone } = changes[item.status];
    return (
        <div className="row change">
            <div>
                <Chip tone={tone}>{text}</Chip> <strong>{item.name}</strong>
                <small>
                    {[item.context, ...item.pages].filter((part) => part !== '').join(' · ')}
                </small>
            </div>
            {item.aspects.map(({ kind, before, after }) => (
                <dl key={kind}>
                    <dt>{aspects[kind]}</dt>
                    <dd>
                        <del>{before.length === 0 ? '없음' : before.join(', ')}</del>
                        <ins>{after.length === 0 ? '없음' : after.join(', ')}</ins>
                    </dd>
                </dl>
            ))}
            {item.reasons.length > 0 && <p>{wordReasons(item)}</p>}
            {item.earlierRunId !== null && (
                <p>
                    {item.status === 'Reappeared' ? '마지막으로 본 실행: ' : '동작을 비교한 실행: '}
                    <a href={links.run(item.earlierRunId)}>더 이전 실행</a>
                </p>
            )}
            <p>
                {item.roles.map((role) => (
                    <span className="role" key={role.role}>
                        {role.role}: {seen[role.seen]}
                    </span>
                ))}
            </p>
        </div>
    );
}
function Changes({ data }: { data: Comparison }): ReactElement {
    const [role, setRole] = useState(all);
    const inRole = data.items.filter(
        ({ roles }) => role === all || roles.some((item) => item.role === role)
    );
    const groups = Map.groupBy(inRole, ({ status }) => status);
    const [chosen, setChosen] = useState<ChangeStatus | null>(null);
    const status =
        chosen ?? order.find((name) => (groups.get(name)?.length ?? 0) > 0) ?? 'Unchanged';
    const items = groups.get(status) ?? [];
    return (
        <section>
            <h2>기능별 변화</h2>
            <div className="bar">
                <Choices
                    label="변화"
                    value={status}
                    onChange={setChosen}
                    items={order.map((value) => ({
                        value,
                        text: changes[value].text,
                        count: groups.get(value)?.length ?? 0,
                    }))}
                />
                <Choices
                    label="역할"
                    value={role}
                    onChange={setRole}
                    items={[
                        { value: all, text: '모든 역할' },
                        ...data.roles.map((item) => ({ value: item.role, text: item.role })),
                    ]}
                />
            </div>
            <p>{changes[status].hint}</p>
            {items.length === 0 && <p className="empty">해당하는 기능이 없습니다.</p>}
            {items.map((item) => (
                <Change key={item.featureId} item={item} />
            ))}
        </section>
    );
}
export function ComparisonPage({
    serviceId,
    head,
    base,
}: {
    serviceId: string;
    head: string;
    base: string | undefined;
}): ReactElement {
    const { data, error } = useLoaded(
        async (signal) => compare(serviceId, head, base, signal),
        [serviceId, head, base]
    );
    return (
        <>
            <div className="title">
                <a href={links.run(head)}>이번 실행으로 돌아가기</a>
                <h1>실행 비교</h1>
            </div>
            <Versions serviceId={serviceId} head={head} base={base ?? data?.base.runId} />
            {error !== null && <Notice title={error} />}
            {!data && error === null && <p className="empty">비교하는 중입니다.</p>}
            {data && data.blockers.length > 0 && (
                <Notice
                    title={`두 실행의 ${data.blockers.map((key) => blockers[key]).join(', ')} 설정이 달라 비교하지 않습니다.`}
                />
            )}
            {data && data.limitations.length > 0 && (
                <Notice title="결과를 읽을 때 주의하세요">
                    <ul>
                        {data.limitations.map((key) => (
                            <li key={key}>{limitations[key]}</li>
                        ))}
                    </ul>
                </Notice>
            )}
            {data?.blockers.length === 0 && (
                <>
                    <Roles data={data} />
                    <Changes data={data} />
                </>
            )}
        </>
    );
}
