import type { ReactNode } from 'react';
import { useFlag } from '../../session/session.js';
import { BeamPanel } from './beam-panel.js';
import { BoardPanel } from './board-panel.js';
import { EngravingPanel } from './engraving-panel.js';

export function CuttingPage(): ReactNode {
    const engraving = useFlag('laser-cutting');
    return (
        <>
            <h1>목재 재단</h1>
            <p>치수는 센티미터로 적습니다. 톱날 두께 3mm는 저희가 더합니다.</p>
            <BoardPanel />
            <BeamPanel />
            {engraving ? <EngravingPanel /> : null}
        </>
    );
}
