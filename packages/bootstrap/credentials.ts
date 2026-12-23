import type { LoginPlan, Scope } from '@ade/contracts';
import type { CredentialSource, QaAccounts } from '@ade/ports';

/** Test account of a role from the environment, or the common one if the role has none. */
function accountOf(role: string): { id: string; secret: string } | undefined {
    const suffix = role.toUpperCase().replaceAll(/[^A-Z\d]/gu, '_');
    const id = process.env['ADE_LOGIN_ID_' + suffix] ?? process.env['ADE_LOGIN_ID'];
    const secret = process.env['ADE_LOGIN_SECRET_' + suffix] ?? process.env['ADE_LOGIN_SECRET'];
    return id !== undefined && secret !== undefined && id !== '' && secret !== ''
        ? { id, secret }
        : undefined;
}
/** Real services always need the user at the login window. */
export class EnvironmentCredentials implements CredentialSource {
    read(scope: Scope, login: LoginPlan): { id: string; secret: string } | undefined {
        if (!scope.isolated || scope.environment !== 'sandbox') return undefined;
        return accountOf(login.role);
    }
}
/** QA runs only against a disposable target, which the use case has checked. */
export class EnvironmentAccounts implements QaAccounts {
    read(role: string): { id: string; secret: string } | undefined {
        return accountOf(role);
    }
}
