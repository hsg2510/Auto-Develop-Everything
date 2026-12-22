import type { ReactNode } from 'react';

export interface Tab<Id extends string> {
    readonly id: Id;
    readonly label: string;
}
interface TabsProps<Id extends string> {
    readonly items: readonly Tab<Id>[];
    readonly current: Id;
    readonly onChange: (id: Id) => void;
}
export function Tabs<Id extends string>({ items, current, onChange }: TabsProps<Id>): ReactNode {
    return (
        <div role="tablist">
            {items.map((item) => (
                <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={item.id === current}
                    onClick={() => {
                        onChange(item.id);
                    }}
                >
                    {item.label}
                </button>
            ))}
        </div>
    );
}
