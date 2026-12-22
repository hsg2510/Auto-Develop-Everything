import type { ReactNode } from 'react';

export interface ButtonProps {
    readonly children: ReactNode;
    readonly onClick?: () => void;
    readonly disabled?: boolean;
    readonly submit?: boolean;
    readonly tone?: 'plain' | 'main';
}
export function Button({
    children,
    onClick,
    disabled = false,
    submit = false,
    tone = 'plain',
}: ButtonProps): ReactNode {
    return (
        <button
            type={submit ? 'submit' : 'button'}
            className={tone}
            disabled={disabled}
            onClick={onClick}
        >
            {children}
        </button>
    );
}
