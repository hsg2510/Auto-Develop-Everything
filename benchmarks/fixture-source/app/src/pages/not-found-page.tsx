import type { ReactNode } from 'react';
import { Link } from '../router/index.js';

export function NotFoundPage(): ReactNode {
    return (
        <>
            <h1>찾는 화면이 여기에는 없네요</h1>
            <Link to="/">처음으로 돌아가기</Link>
        </>
    );
}
