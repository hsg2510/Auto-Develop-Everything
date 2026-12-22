import type { ReactNode } from 'react';
import type { Role } from '../session/roles.js';
import { useSession } from '../session/session.js';

interface CanProps {
    readonly anyOf?: readonly Role[];
    readonly permission?: string;
    readonly children: ReactNode;
}
/** 맡은 일이나 권한이 맞는 사람에게만 보여 준다. */
export function Can({ anyOf, permission, children }: CanProps): ReactNode {
    const session = useSession();
    if (anyOf && !anyOf.includes(session.role)) return null;
    if (permission !== undefined && !session.permissions.includes(permission)) return null;
    return children;
}
