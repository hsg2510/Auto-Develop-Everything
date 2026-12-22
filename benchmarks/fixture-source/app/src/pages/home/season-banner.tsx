import type { ReactNode } from 'react';
import { Link } from '../../router/index.js';

/** 봄맞이 행사 때 첫 화면 위에 두던 띠. 내년에 다시 쓴다. */
export function SeasonBanner(): ReactNode {
    return (
        <aside className="panel">
            <strong>봄맞이 원예 공구 나들이</strong>
            <Link to="/tools">공구 둘러보기</Link>
        </aside>
    );
}
