import { useState, type ReactNode } from 'react';
import { fetchBoard } from '../../api/staff.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { Button } from '../../ui/button.js';

/** 문 옆 태블릿에 띄워 두는 화면. */
export function BoardPage(): ReactNode {
    const [large, setLarge] = useState(false);
    const [night, setNight] = useState(false);
    const lines = useLoaded(fetchBoard, 'board') ?? [];
    return (
        <main style={{ fontSize: large ? 32 : 20, background: night ? '#222' : '#fff' }}>
            <h1>오늘의 공방</h1>
            {lines.map((line) => (
                <p key={line}>{line}</p>
            ))}
            <Button
                onClick={() => {
                    setLarge(true);
                }}
            >
                글자 키우기
            </Button>
            <Button
                onClick={() => {
                    setNight(true);
                }}
            >
                밤 화면으로
            </Button>
        </main>
    );
}
