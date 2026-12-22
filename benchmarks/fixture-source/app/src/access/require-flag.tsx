import type { ReactNode } from 'react';
import { Navigate } from '../router/index.js';
import { useFlag } from '../session/session.js';

interface RequireFlagProps {
    readonly name: string;
    readonly children: ReactNode;
}
export function RequireFlag({ name, children }: RequireFlagProps): ReactNode {
    const on = useFlag(name);
    if (!on) return <Navigate to="/" replace />;
    return <>{children}</>;
}
