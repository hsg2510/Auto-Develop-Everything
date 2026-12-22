import { useState, type ReactNode } from 'react';
import { fetchJobs, startJob } from '../../api/staff.js';
import { useAction } from '../../hooks/use-action.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { Button } from '../../ui/button.js';

export function LaserPage(): ReactNode {
    const jobs = useLoaded(fetchJobs, 'jobs') ?? [];
    const [safety, setSafety] = useState(false);
    const start = useAction(() => startJob('이름표'));
    return (
        <>
            <h1>레이저 절단</h1>
            <p>앞에 {jobs.length}건이 있습니다.</p>
            <Button onClick={start.run}>이름표 절단 맡기기</Button>
            <Button
                onClick={() => {
                    setSafety(true);
                }}
            >
                안전 수칙 보기
            </Button>
            {safety && <p>덮개를 닫은 채로만 움직입니다.</p>}
            <p className="notice">{start.message}</p>
        </>
    );
}
