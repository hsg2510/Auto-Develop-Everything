import type { ReactNode } from 'react';

export function Panel(props: { readonly title: string; readonly children: ReactNode }): ReactNode {
    return (
        <section className="panel" aria-label={props.title}>
            <h2>{props.title}</h2>
            {props.children}
        </section>
    );
}
