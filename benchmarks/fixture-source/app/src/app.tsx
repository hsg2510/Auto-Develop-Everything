import type { ReactNode } from 'react';
import { RequireFlag } from './access/require-flag.js';
import { RequireRole } from './access/require-role.js';
import { AppLayout } from './pages/app-layout.js';
import { BenchesPage } from './pages/benches/benches-page.js';
import { BoardPage } from './pages/board/board-page.js';
import { CoursesPage } from './pages/classes/courses-page.js';
import { CuttingPage } from './pages/cutting/cutting-page.js';
import { HomePage } from './pages/home/home-page.js';
import { LaserPage } from './pages/laser/laser-page.js';
import { LoansPage } from './pages/my/loans-page.js';
import { MyLayout } from './pages/my/my-layout.js';
import { NoticesPage } from './pages/my/notices-page.js';
import { NotFoundPage } from './pages/not-found-page.js';
import { RepairsPage } from './pages/repairs/repairs-page.js';
import { StockPage } from './pages/staff/stock-page.js';
import { ToolPage } from './pages/tools/tool-page.js';
import { ToolsPage } from './pages/tools/tools-page.js';
import { Navigate, Route, Routes } from './router/index.js';
import { STAFF_ROLES } from './session/roles.js';

export function App(): ReactNode {
    return (
        <Routes>
            <Route path="/" element={<AppLayout />}>
                <Route index element={<HomePage />} />
                <Route path="tools" element={<ToolsPage />} />
                <Route path="tools/:toolId" element={<ToolPage />} />
                <Route path="benches" element={<BenchesPage />} />
                <Route path="workbench" element={<Navigate to="/benches" replace />} />
                <Route path="repairs" element={<RepairsPage />} />
                <Route path="cutting" element={<CuttingPage />} />
                <Route path="classes" element={<CoursesPage />} />
                <Route path="my" element={<MyLayout />}>
                    <Route index element={<LoansPage />} />
                    <Route path="notices" element={<NoticesPage />} />
                </Route>
                <Route element={<RequireRole anyOf={STAFF_ROLES} />}>
                    <Route path="staff/stock" element={<StockPage />} />
                </Route>
                <Route
                    path="laser"
                    element={
                        <RequireFlag name="laser-cutting">
                            <LaserPage />
                        </RequireFlag>
                    }
                />
                <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route path="/board" element={<BoardPage />} />
        </Routes>
    );
}
