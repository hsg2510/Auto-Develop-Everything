import { useEffect, useState, type DependencyList, type ReactElement, type ReactNode } from 'react';
import type { RunCard } from '@ade/contracts';
import { readPicture, wordsFor } from './api.js';
import { count, type Tone } from './wording.js';

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }): ReactElement {
    return <span className={'chip ' + tone}>{children}</span>;
}
export function Notice({ title, children }: { title: string; children?: ReactNode }): ReactElement {
    return (
        <div className="notice" role="status">
            <strong>{title}</strong>
            {children}
        </div>
    );
}
export function Tile({
    name,
    value,
    limit,
    note,
}: {
    name: string;
    value: string;
    // Share of a budget that is used up, from 0 to 1.
    limit?: number;
    note: string;
}): ReactElement {
    const share = Math.min(1, limit ?? 0);
    return (
        <div>
            <strong>{name}</strong>
            <b>{value}</b>
            {limit !== undefined && (
                <span className="meter" aria-hidden="true">
                    <i style={{ width: String(share * 100) + '%' }} />
                </span>
            )}
            <small>{note}</small>
        </div>
    );
}
/** Values under one name. Nothing at all when there are none. */
export function Lines({
    name,
    items,
}: {
    name: string;
    items: readonly string[];
}): ReactElement | null {
    if (items.length === 0) return null;
    return (
        <>
            <dt>{name}</dt>
            <dd>
                {items.map((item) => (
                    <div key={item}>{item}</div>
                ))}
            </dd>
        </>
    );
}
/** One finding with what is known about it. */
export function Item({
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

export interface Choice<T extends string> {
    readonly value: T;
    readonly text: string;
    readonly count?: number;
}
/** Buttons of which exactly one is active. */
export function Choices<T extends string>({
    label,
    items,
    value,
    onChange,
}: {
    label: string;
    items: readonly Choice<T>[];
    value: T;
    onChange: (value: T) => void;
}): ReactElement {
    return (
        <div className="choices" role="group" aria-label={label}>
            {items.map((item) => (
                <button
                    key={item.value}
                    type="button"
                    aria-pressed={item.value === value}
                    onClick={() => {
                        onChange(item.value);
                    }}
                >
                    {item.text}
                    {item.count !== undefined && <span>{count(item.count)}</span>}
                </button>
            ))}
        </div>
    );
}

export interface Loaded<T> {
    readonly data: T | null;
    readonly error: string | null;
}
/** Loads again when an input changes. The answer to an outdated question is dropped. */
export function useLoaded<T>(
    load: (signal: AbortSignal) => Promise<T>,
    inputs: DependencyList
): Loaded<T> {
    const [state, setState] = useState<Loaded<T>>({ data: null, error: null });
    useEffect(() => {
        const abort = new AbortController();
        setState({ data: null, error: null });
        load(abort.signal).then(
            (data) => {
                if (!abort.signal.aborted) setState({ data, error: null });
            },
            (error: unknown) => {
                if (!abort.signal.aborted) setState({ data: null, error: wordsFor(error) });
            }
        );
        return () => {
            abort.abort();
        };
    }, inputs);
    return state;
}
/** A masked screenshot. It needs the token, so an address in `src` would not work. */
export function Picture({
    run,
    id,
    title,
}: {
    run: Pick<RunCard, 'serviceId' | 'runId'>;
    id: string;
    title: string;
}): ReactElement {
    const [source, setSource] = useState<string | null>(null);
    const { data, error } = useLoaded(
        async (signal) => readPicture(run, id, signal),
        [run.runId, id]
    );
    useEffect(() => {
        if (!data) return;
        const url = URL.createObjectURL(data);
        setSource(url);
        return () => {
            URL.revokeObjectURL(url);
        };
    }, [data]);
    if (error !== null) return <p className="missing">{error}</p>;
    return source === null ? (
        <p className="missing">화면을 불러오는 중</p>
    ) : (
        <img src={source} alt={title + ' 화면 (민감 정보 가림)'} />
    );
}
