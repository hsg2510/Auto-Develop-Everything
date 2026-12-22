import type { ReactNode } from 'react';
import { NavLink, Outlet } from '../../router/index.js';

export function MyLayout(): ReactNode {
    return (
        <>
            <h1>내 공방</h1>
            <nav aria-label="내 공방 메뉴" className="row">
                <NavLink to="/my">빌린 공구</NavLink>
                <NavLink to="/my/notices">알림 받기</NavLink>
            </nav>
            <Outlet />
        </>
    );
}
