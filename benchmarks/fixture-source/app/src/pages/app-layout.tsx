import type { ReactNode } from 'react';
import { Can } from '../access/can.js';
import { Link, NavLink, Outlet } from '../router/index.js';
import { STAFF_ROLES } from '../session/roles.js';
import { useFlag, useSession } from '../session/session.js';

const MENU = [
    { to: '/tools', label: '공구 빌리기' },
    { to: '/benches', label: '작업대' },
    { to: '/repairs', label: '고쳐 쓰기' },
    { to: '/cutting', label: '목재 재단' },
    { to: '/classes', label: '강습' },
    { to: '/my', label: '내 공방' },
];

export function AppLayout(): ReactNode {
    const { name } = useSession();
    const laser = useFlag('laser-cutting');
    return (
        <>
            <header>
                <Link to="/">모퉁이 공방</Link>
                <nav aria-label="주 메뉴">
                    {MENU.map((item) => (
                        <NavLink key={item.to} to={item.to}>
                            {item.label}
                        </NavLink>
                    ))}
                    {laser && <NavLink to="/laser">레이저 절단</NavLink>}
                    <Can anyOf={STAFF_ROLES}>
                        <NavLink to="/staff/stock">재고 관리</NavLink>
                    </Can>
                </nav>
                <span>{name} 님</span>
            </header>
            <main>
                <Outlet />
            </main>
        </>
    );
}
