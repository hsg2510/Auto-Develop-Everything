import type { LoginPlan, Scope } from '@ade/contracts';
import type { CredentialSource } from '@ade/ports';

/** Test account from the environment. Real services always need the user at the login window. */
export class EnvironmentCredentials implements CredentialSource {
    read(scope: Scope, login: LoginPlan): { id: string; secret: string } | undefined {
        if (!scope.isolated || scope.environment !== 'sandbox') return undefined;
        const suffix = login.role.toUpperCase().replaceAll(/[^A-Z\d]/gu, '_');
        const id = process.env['ADE_LOGIN_ID_' + suffix] ?? process.env['ADE_LOGIN_ID'];
        const secret = process.env['ADE_LOGIN_SECRET_' + suffix] ?? process.env['ADE_LOGIN_SECRET'];
        return id !== undefined && secret !== undefined && id !== '' && secret !== ''
            ? { id, secret }
            : undefined;
    }
}
