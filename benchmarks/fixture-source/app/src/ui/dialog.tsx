import type { ReactNode } from 'react';
import { Button } from './button.js';

interface DialogProps {
    readonly title: string;
    readonly onClose: () => void;
    readonly children: ReactNode;
}
export function Dialog({ title, onClose, children }: DialogProps): ReactNode {
    return (
        <div role="dialog" aria-label={title} className="dialog">
            <h2>{title}</h2>
            {children}
            <Button onClick={onClose}>닫기</Button>
        </div>
    );
}
