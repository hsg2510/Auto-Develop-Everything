import { createContext, useContext, type ReactNode } from 'react';
import type { Role } from './roles.js';

export interface Session {
    readonly name: string;
    readonly role: Role;
    readonly permissions: readonly string[];
    readonly flags: readonly string[];
}
const visitor: Session = { name: '', role: 'member', permissions: [], flags: [] };
const SessionContext = createContext(visitor);

export function SessionProvider(props: {
    readonly value: Session;
    readonly children: ReactNode;
}): ReactNode {
    return <SessionContext.Provider value={props.value}>{props.children}</SessionContext.Provider>;
}
export function useSession(): Session {
    return useContext(SessionContext);
}
export function useRole(roles: readonly Role[]): boolean {
    return roles.includes(useSession().role);
}
export function usePermission(permission: string): boolean {
    return useSession().permissions.includes(permission);
}
export function useFlag(flag: string): boolean {
    return useSession().flags.includes(flag);
}
