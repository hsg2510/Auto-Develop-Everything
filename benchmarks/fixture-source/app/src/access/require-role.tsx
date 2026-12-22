import type { ReactNode } from 'react';
import { Navigate, Outlet } from '../router/index.js';
import type { Role } from '../session/roles.js';
import { useRole } from '../session/session.js';

export function RequireRole({ anyOf }: { readonly anyOf: readonly Role[] }): ReactNode {
    const allowed = useRole(anyOf);
    return allowed ? <Outlet /> : <Navigate to="/" replace />;
}
