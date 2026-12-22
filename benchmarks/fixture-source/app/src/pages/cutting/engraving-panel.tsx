import { useState, type ReactNode } from 'react';
import { Button } from '../../ui/button.js';
import { Panel } from '../../ui/panel.js';

/** 레이저 절단기를 들이면 함께 연다. */
export function EngravingPanel(): ReactNode {
    const [open, setOpen] = useState(false);
    return (
        <Panel title="글자 새기기">
            <Button
                onClick={() => {
                    setOpen(true);
                }}
            >
                글꼴 견본 보기
            </Button>
            {open && <p>명조와 고딕 두 가지를 새길 수 있습니다.</p>}
        </Panel>
    );
}
