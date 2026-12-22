import { useMemo, useState, type ReactElement } from 'react';
import type { ReportView } from '@ade/contracts';
import { layoutPages, rolesOf, type PageMap, type PageNode } from './layout.js';
import { Choices, Picture } from './pieces.js';
import { count } from './wording.js';

const size = { width: 216, height: 58, gapX: 64, gapY: 14, edge: 20 };
function positionOf({ column, row }: PageNode) {
    return {
        left: size.edge + column * (size.width + size.gapX),
        top: size.edge + row * (size.height + size.gapY),
    };
}
function curve(from: PageNode, to: PageNode): string {
    const [start, end] = [positionOf(from), positionOf(to)];
    const [y1, y2] = [start.top + size.height / 2, end.top + size.height / 2];
    const forward = end.left > start.left;
    const x1 = start.left + (forward ? size.width : 0);
    const x2 = end.left + (forward || start.left === end.left ? 0 : size.width);
    const bend = forward || start.left !== end.left ? (x2 - x1) / 2 : -size.gapX / 2;
    return `M${String(x1)},${String(y1)} C${String(x1 + bend)},${String(y1)} ${String(x2 - (forward || start.left !== end.left ? bend : -bend))},${String(y2)} ${String(x2)},${String(y2)}`;
}
function Edges({ map, selected }: { map: PageMap; selected: string | null }): ReactElement {
    const pages = new Map(map.pages.map((page) => [page.id, page]));
    const tree = map.pages.flatMap((page) => {
        const parent = page.parent === null ? undefined : pages.get(page.parent);
        return parent ? [{ key: page.id, path: curve(parent, page) }] : [];
    });
    const own = map.links.flatMap(({ from, to }) => {
        const [start, end] = [pages.get(from), pages.get(to)];
        if (!start || !end || (from !== selected && to !== selected)) return [];
        const way = from === selected ? 'out' : 'in';
        return [{ key: way + (way === 'out' ? to : from), way, path: curve(start, end) }];
    });
    return (
        <svg aria-hidden="true">
            {tree.map(({ key, path }) => (
                <path key={key} d={path} />
            ))}
            {own.map(({ key, way, path }) => (
                <path key={key} className={way} d={path} />
            ))}
        </svg>
    );
}
interface Selection {
    readonly page: PageNode;
    readonly map: PageMap;
    readonly view: ReportView;
    readonly onSelect: (id: string) => void;
}
function Neighbours({ page, map, onSelect }: Omit<Selection, 'view'>): ReactElement {
    const titles = new Map(map.pages.map(({ id, title }) => [id, title]));
    const groups = [
        {
            name: '여기서 갈 수 있는 화면',
            ids: map.links.filter((l) => l.from === page.id).map((l) => l.to),
        },
        {
            name: '여기로 오는 화면',
            ids: map.links.filter((l) => l.to === page.id).map((l) => l.from),
        },
    ];
    return (
        <>
            {groups.map(({ name, ids }) => (
                <div key={name}>
                    <h3>{name}</h3>
                    {ids.length === 0 && <p>기록된 이동이 없습니다.</p>}
                    {ids.map((id) => (
                        <button
                            key={id}
                            type="button"
                            className="link"
                            onClick={() => {
                                onSelect(id);
                            }}
                        >
                            {titles.get(id)}
                        </button>
                    ))}
                </div>
            ))}
        </>
    );
}
function PageDetail({ page, map, view, onSelect }: Selection): ReactElement {
    const evidence = new Map(view.evidence.map((item) => [item.id, item]));
    const pictures = page.states.flatMap(({ id, evidenceIds, observation }) => {
        const shot = evidenceIds.find((key) => evidence.get(key)?.kind === 'screenshot');
        const { headings, dialogs, title } = observation;
        return shot === undefined ? [] : [{ id, shot, name: dialogs[0] ?? headings[0] ?? title }];
    });
    const stateIds = new Set(page.states.map(({ id }) => id));
    const features = view.features.filter((f) => f.stateIds.some((id) => stateIds.has(id)));
    const shown = pictures.slice(0, 6);
    return (
        <section className="page-detail" aria-live="polite">
            <h2>{page.title}</h2>
            <p>
                <code>{page.id}</code> · 관찰한 화면 상태 {count(page.states.length)}개 · 기능{' '}
                {count(features.length)}개
            </p>
            {shown.length > 0 && (
                <div className="gallery">
                    {shown.map(({ id, shot, name }) => (
                        <figure key={id}>
                            <Picture run={view} id={shot} title={name} />
                            <figcaption>{name}</figcaption>
                        </figure>
                    ))}
                </div>
            )}
            {pictures.length > shown.length && (
                <p>
                    화면 {count(pictures.length)}개 중 {count(shown.length)}개를 표시합니다.
                </p>
            )}
            <Neighbours page={page} map={map} onSelect={onSelect} />
        </section>
    );
}
/** Pages in columns by their distance from the start. Lines show how each was first reached. */
export function PageGraph({ view }: { view: ReportView }): ReactElement {
    const roles = rolesOf(view);
    const [chosen, setChosen] = useState<string | null>(null);
    const role = roles.find((name) => name === chosen) ?? roles.at(-1) ?? view.scope.role;
    const map = useMemo(() => layoutPages(view, role), [view, role]);
    const [selected, setSelected] = useState<string | null>(null);
    const page = map.pages.find(({ id }) => id === selected);
    const width = size.edge * 2 + map.columns * (size.width + size.gapX) - size.gapX;
    const height = size.edge * 2 + map.rows * (size.height + size.gapY) - size.gapY;
    return (
        <>
            <div className="bar">
                <Choices
                    label="역할"
                    value={role}
                    onChange={setChosen}
                    items={roles.map((value) => ({ value, text: value }))}
                />
                <span>화면을 고르면 오가는 길을 모두 표시합니다.</span>
            </div>
            <div className="map">
                <div style={{ width, height }}>
                    <Edges map={map} selected={page?.id ?? null} />
                    {map.pages.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            className="page"
                            aria-pressed={item.id === page?.id}
                            title={item.title + '\n' + item.id}
                            style={{ ...positionOf(item), width: size.width, height: size.height }}
                            onClick={() => {
                                setSelected(item.id);
                            }}
                        >
                            <b>{item.title}</b>
                            <small>{item.id}</small>
                        </button>
                    ))}
                </div>
            </div>
            {page && <PageDetail page={page} map={map} view={view} onSelect={setSelected} />}
        </>
    );
}
