import { useState, type ReactElement, type ReactNode } from 'react';
import type {
    ConditionRule,
    DesignProfile,
    EntityModel,
    Insight,
    LiveFinding,
    ReportView,
    Route,
    VisualFinding,
} from '@ade/contracts';
import { Chip, Choices, Picture } from './pieces.js';
import { count, labels, type Tone } from './wording.js';

const MOST = 60;
const sections = ['conditions', 'visuals', 'live', 'entities', 'designs', 'routes'] as const;
type Section = (typeof sections)[number];
const titles: Readonly<Record<Section, string>> = {
    conditions: '복합 조건',
    visuals: '그림 속 조작',
    live: '실시간 영역',
    entities: '도메인 모델',
    designs: '시각 디자인',
    routes: '최단 경로',
};
const about: Readonly<Record<Section, string>> = {
    conditions: '여러 설정이 함께 맞아야 쓸 수 있는 컨트롤입니다. 설정을 하나씩 빼며 확인했습니다.',
    visuals: '빈 곳을 눌렀을 때와 결과가 다른 도형만 동작한다고 봅니다.',
    live: '누르지 않아도 스스로 바뀌는 영역입니다. 행동의 결과와 구분했습니다.',
    entities: '저장하는 양식과 컨트롤 이름에서 정리했습니다. 실제 구조와 다를 수 있습니다.',
    designs: '화면에 보이는 요소가 실제로 쓰는 스타일입니다. 창 크기와 언어별로 나눴습니다.',
    routes: '시작 화면에서 가장 짧은 길입니다. 가는 도중에 데이터를 바꾸는 행동은 넣지 않습니다.',
};

/** A colour of the observed page. Anything else than a plain colour is left out. */
function paint(color: string): { background?: string } {
    return /^#[\da-f]{6}$/.test(color) ? { background: color } : {};
}
function share(part: number): string {
    return String(part * 100) + '%';
}
function Item({
    title,
    chips,
    children,
}: {
    title: string;
    chips: readonly (readonly [text: string, tone: Tone])[];
    children: ReactNode;
}): ReactElement {
    return (
        <div className="row">
            <strong>{title}</strong>{' '}
            {chips.map(([text, tone]) => (
                <Chip key={text} tone={tone}>
                    {text}
                </Chip>
            ))}
            {children}
        </div>
    );
}
function Condition({ rule }: { rule: ConditionRule }): ReactElement {
    const { name, status, reproduced, factors, otherwise, template, role, trials } = rule;
    const again = reproduced ? '다시 해도 같은 결과' : '재현 전';
    const chips = [
        [labels.conditions[status], status === 'Supported' ? 'good' : 'wait'],
        [again, reproduced ? 'good' : 'plain'],
    ] as const;
    return (
        <Item title={name} chips={chips}>
            <dl>
                <dt>필요한 설정</dt>
                <dd>
                    {factors.map((factor) => (
                        <div key={factor.actionId}>{labels.factor(factor)}</div>
                    ))}
                </dd>
                <dt>맞지 않으면</dt>
                <dd>{labels.otherwise[otherwise]}</dd>
                <dt>있는 화면</dt>
                <dd>{template + ' · ' + role}</dd>
                <dt>확인한 조합</dt>
                <dd>
                    {trials.map((trial) => {
                        const words = labels.trial(trial, factors);
                        const result = trial.available ? '사용할 수 있음' : '사용할 수 없음';
                        return (
                            <div key={words}>
                                {words} → {result} ({count(trial.attemptIds.length)}번)
                            </div>
                        );
                    })}
                </dd>
            </dl>
        </Item>
    );
}
const visualTones = { Confirmed: 'good', Candidate: 'wait', Inert: 'plain' } as const;
function Visual({ found, view }: { found: VisualFinding; view: ReportView }): ReactElement {
    const { name, status, surface, technique, area, tone, effects, reason } = found;
    const shot = found.evidenceIds.find((id) =>
        view.evidence.some((item) => item.id === id && item.kind === 'screenshot')
    );
    const place = { left: share(area.x), top: share(area.y) };
    const size = { width: share(area.width), height: share(area.height) };
    return (
        <Item title={name} chips={[[labels.visuals[status], visualTones[status]]]}>
            <div className="plan" aria-hidden="true">
                <i style={{ ...place, ...size, ...paint(tone) }} />
            </div>
            <dl>
                <dt>그림</dt>
                <dd>{surface + ' · ' + labels.techniques[technique]}</dd>
                {effects.length > 0 && <dt>관찰한 결과</dt>}
                {effects.length > 0 && <dd>{effects.join(', ')}</dd>}
                {status === 'Candidate' && <dt>확인 못 한 이유</dt>}
                {status === 'Candidate' && (
                    <dd>{reason === null ? '아직 눌러 보지 않음' : labels.reason(reason)}</dd>
                )}
            </dl>
            {shot !== undefined && (
                <details>
                    <summary>화면 보기</summary>
                    <Picture run={view} id={shot} title={name} />
                </details>
            )}
        </Item>
    );
}
function Live({ region }: { region: LiveFinding }): ReactElement {
    const { name, source, change, template, role, stateIds } = region;
    const chips = [
        [labels.liveSources[source], 'plain'],
        [labels.liveChanges[change], 'plain'],
    ] as const;
    return (
        <Item title={name} chips={chips}>
            <p>{[template, role, '상태 ' + count(stateIds.length) + '개'].join(' · ')}</p>
        </Item>
    );
}
function Entity({ entity }: { entity: EntityModel }): ReactElement {
    const { name, fields, operations, guesses } = entity;
    return (
        <Item title={name} chips={[]}>
            <dl>
                <dt>항목</dt>
                <dd>
                    {fields.map((field) => (
                        <div key={field.actionId}>
                            {[field.name, field.type, ...(field.required ? ['필수'] : [])].join(
                                ' · '
                            )}
                            {field.options.length > 0 && (
                                <small>선택지 · {field.options.join(', ')}</small>
                            )}
                            {field.rules.map(({ rule, status }) => (
                                <small key={rule}>{rule + ' · ' + labels.hypotheses[status]}</small>
                            ))}
                        </div>
                    ))}
                </dd>
                <dt>할 수 있는 일</dt>
                <dd>
                    {operations.map(({ effect, featureId, name: feature, observed }) => (
                        <div key={featureId}>
                            {labels.effects[effect] + ' · ' + feature}
                            {observed ? ' · 결과를 봄' : ' · 실행하지 않음'}
                        </div>
                    ))}
                </dd>
                {guesses.length > 0 && <dt>AI 추론</dt>}
                {guesses.length > 0 && <dd>{guesses.join(' ')}</dd>}
            </dl>
        </Item>
    );
}
function amounts(items: DesignProfile['spacing']): string {
    return items.map(({ value, uses }) => String(value) + 'px (' + count(uses) + '회)').join(', ');
}
function Design({ design }: { design: DesignProfile }): ReactElement {
    const { view, language, stateIds, colors, typography, spacing, radii, motions } = design;
    const size = String(view.width) + ' × ' + String(view.height);
    const measured = '화면 ' + count(stateIds.length) + '개에서 측정';
    return (
        <Item title={size + ' · ' + language} chips={[[measured, 'plain']]}>
            <div className="swatches">
                {colors.map(({ value, uses }) => (
                    <div key={value.paints + value.color}>
                        <i style={paint(value.color)} />
                        <code>{value.color}</code>
                        <small>{labels.paints[value.paints] + ' ' + count(uses) + '회'}</small>
                    </div>
                ))}
            </div>
            <dl>
                <dt>글자</dt>
                <dd>
                    {typography.map((item) => (
                        <div key={JSON.stringify(item.value)}>{labels.typeface(item)}</div>
                    ))}
                </dd>
                <dt>간격</dt>
                <dd>{amounts(spacing)}</dd>
                <dt>모서리</dt>
                <dd>{amounts(radii)}</dd>
                <dt>전환</dt>
                <dd>{motions.map(({ value }) => value).join(', ')}</dd>
            </dl>
        </Item>
    );
}
function Routes({ routes, view }: { routes: readonly Route[]; view: ReportView }): ReactElement {
    const names = new Map(view.features.map(({ id, name }) => [id, name]));
    const saving = ({ steps, discovered }: Route) => discovered - steps.length;
    const sorted = routes.toSorted((a, b) => saving(b) - saving(a)).slice(0, MOST);
    const several = new Set(routes.map(({ role }) => role)).size > 1;
    return (
        <>
            <div className="scroll">
                <table>
                    <thead>
                        <tr>
                            <th>기능</th>
                            <th>가장 짧은 길</th>
                            <th className="number">단계</th>
                            <th className="number">처음 찾은 길</th>
                            {several && <th>역할</th>}
                            <th>근거</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sorted.map((route) => (
                            <tr key={route.role + ' ' + route.featureId}>
                                <td>{names.get(route.featureId)}</td>
                                <td>{route.steps.map(({ name }) => name).join(' → ')}</td>
                                <td className="number">{route.steps.length}</td>
                                <td className="number">{route.discovered}</td>
                                {several && <td>{route.role}</td>}
                                <td>{route.walked ? '실행함' : '이동을 이어 붙임'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {routes.length > MOST && (
                <p>
                    전체 {count(routes.length)}개 중 {count(MOST)}개입니다. 나머지는 보고서에
                    있습니다.
                </p>
            )}
        </>
    );
}
function itemsOf(
    section: Exclude<Section, 'routes'>,
    insight: Insight,
    view: ReportView
): ReactNode {
    switch (section) {
        case 'conditions': {
            return insight.conditions.map((rule) => <Condition key={rule.id} rule={rule} />);
        }
        case 'visuals': {
            const order = Object.keys(visualTones);
            return insight.visuals
                .toSorted((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
                .map((found) => <Visual key={found.actionId} found={found} view={view} />);
        }
        case 'live': {
            return insight.live.map((region) => (
                <Live
                    key={JSON.stringify([region.template, region.role, region.name, region.change])}
                    region={region}
                />
            ));
        }
        case 'entities': {
            return insight.entities.map((entity) => <Entity key={entity.id} entity={entity} />);
        }
        case 'designs': {
            return insight.designs.map((design) => (
                <Design key={JSON.stringify([design.view, design.language])} design={design} />
            ));
        }
    }
}
/** What the records of a run add up to. */
export function InsightView({ view }: { view: ReportView }): ReactElement {
    const { insight } = view;
    const [chosen, setChosen] = useState<Section | null>(null);
    if (!insight) return <p className="empty">이 실행에는 심층 분석이 없습니다.</p>;
    const section = chosen ?? sections.find((name) => insight[name].length > 0) ?? 'conditions';
    const items = sections.map((value) => ({
        value,
        text: titles[value],
        count: insight[value].length,
    }));
    return (
        <>
            <div className="bar">
                <Choices label="심층 분석" value={section} onChange={setChosen} items={items} />
            </div>
            <p>{about[section]}</p>
            {insight[section].length === 0 && <p className="empty">찾은 내용이 없습니다.</p>}
            {section === 'routes' ? (
                <Routes routes={insight.routes} view={view} />
            ) : (
                itemsOf(section, insight, view)
            )}
        </>
    );
}
