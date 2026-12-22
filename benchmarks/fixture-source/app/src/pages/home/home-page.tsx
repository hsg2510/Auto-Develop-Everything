import { useState, type ReactNode } from 'react';
import { useCompact } from '../../hooks/use-compact.js';
import { Link } from '../../router/index.js';
import { Button } from '../../ui/button.js';
import { VisitBar, VisitCard } from './visit.js';

export function HomePage(): ReactNode {
    const [guideOpen, setGuideOpen] = useState(false);
    const compact = useCompact();

    return (
        <>
            <h1>동네 공구와 작업대를 함께 씁니다</h1>
            <p>빌리고, 고치고, 배우는 곳입니다. 화요일부터 토요일까지 엽니다.</p>
            <p className="row">
                <Link to="/tools">공구 둘러보기</Link>
                <Link to="/my/notices">반납 일정 보기</Link>
            </p>
            <Button
                onClick={() => {
                    setGuideOpen(true);
                }}
            >
                이용 방법 펼치기
            </Button>
            {guideOpen && (
                <div>
                    <p>작업대와 전동 공구는 안전 강습을 들은 분께 열어 드립니다.</p>
                    <Link to="/classes">강습부터 듣기</Link>
                </div>
            )}
            {compact ? <VisitBar /> : <VisitCard />}
        </>
    );
}
