import { useState, type ReactElement, type ReactNode } from 'react';
import type { FeatureRecord, ReportView } from '@ade/contracts';
import { SourceDigest } from '@ade/reporting';
import { rolesOf } from './layout.js';
import { Choices, Lines, Picture } from './pieces.js';
import { count, labels } from './wording.js';

const all = '';
function seenBy(feature: FeatureRecord, view: ReportView): readonly string[] {
    return feature.roles ?? [view.scope.role];
}
/** The strongest thing that was established about a feature. */
export function levelOf({ levels }: FeatureRecord): FeatureRecord['levels'][number] | undefined {
    const order = [
        'Verified',
        'Reproduced',
        'Observed',
        'Executed',
        'Discovered',
        'Inferred',
    ] as const;
    return order.find((level) => levels.includes(level));
}
function Code({ feature, view }: { feature: FeatureRecord; view: ReportView }): ReactNode {
    if (!view.source) return null;
    const item = new SourceDigest(view.source, view, labels).feature(feature.id);
    return item?.lines.map(([name, values]) => (
        <Lines key={name} name={'코드 · ' + name} items={values} />
    ));
}
function Feature({ feature, view }: { feature: FeatureRecord; view: ReportView }): ReactElement {
    const states = view.states.filter(({ id }) => feature.stateIds.includes(id));
    const pages = [...new Set(states.map(({ template }) => template))];
    const evidence = new Map(view.evidence.map((item) => [item.id, item]));
    const shot = [...feature.evidenceIds, ...states.flatMap((state) => state.evidenceIds)].find(
        (id) => evidence.get(id)?.kind === 'screenshot'
    );
    const level = levelOf(feature);
    return (
        <article>
            <p>{[feature.category, feature.context].filter((part) => part !== '').join(' · ')}</p>
            <h2>{feature.name}</h2>
            <p>{feature.description}</p>
            <dl>
                <dt>확인 수준</dt>
                <dd>{level === undefined ? '기록 없음' : labels.levels[level]}</dd>
                <dt>역할</dt>
                <dd>{seenBy(feature, view).join(', ')}</dd>
                <Lines name="화면" items={pages} />
                <Lines name="다른 이름" items={feature.aliases} />
                <Lines name="필요한 상태" items={feature.preconditions} />
                <Lines name="입력" items={feature.inputs} />
                <Lines name="입력 조건" items={feature.constraints} />
                <Lines name="관찰한 결과" items={feature.observedEffects} />
                <Code feature={feature} view={view} />
            </dl>
            {shot !== undefined && <Picture run={view} id={shot} title={feature.name} />}
        </article>
    );
}
export function FeatureList({ view }: { view: ReportView }): ReactElement {
    const [query, setQuery] = useState('');
    const [role, setRole] = useState(all);
    const [chosen, setChosen] = useState<string | null>(null);
    const wanted = query.trim().toLowerCase();
    const matching = view.features.filter(({ name, context, category }) =>
        [name, context, category].join('\n').toLowerCase().includes(wanted)
    );
    const items = matching.filter((f) => role === all || seenBy(f, view).includes(role));
    const roles = rolesOf(view).map((value) => ({
        value,
        text: value,
        count: matching.filter((feature) => seenBy(feature, view).includes(value)).length,
    }));
    const feature = items.find(({ id }) => id === chosen) ?? items[0];
    return (
        <>
            <div className="bar">
                <input
                    type="search"
                    aria-label="기능 찾기"
                    placeholder="기능 이름이나 위치"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                    }}
                />
                <Choices
                    label="역할"
                    value={role}
                    onChange={setRole}
                    items={[{ value: all, text: '모든 역할', count: matching.length }, ...roles]}
                />
            </div>
            {feature ? (
                <div className="grid">
                    <aside>
                        {items.map((item) => {
                            const level = levelOf(item);
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    className="entry"
                                    aria-current={item.id === feature.id}
                                    onClick={() => {
                                        setChosen(item.id);
                                    }}
                                >
                                    <span>
                                        {item.name}
                                        <small>{item.context}</small>
                                    </span>
                                    <em>{level === undefined ? '' : labels.levels[level]}</em>
                                </button>
                            );
                        })}
                    </aside>
                    <Feature feature={feature} view={view} />
                </div>
            ) : (
                <p className="empty">
                    {view.features.length === 0
                        ? '아직 확인한 기능이 없습니다.'
                        : `조건에 맞는 기능이 없습니다. 전체 ${count(view.features.length)}개`}
                </p>
            )}
        </>
    );
}
