import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';

/**
 * Loaded into npm before anything else. Settings of the user and redirects of a server could lead a
 * package or a login to another place, and npm would follow. Only one registry can be reached.
 */
const allowed = new URL(process.env.RELEASE_ONLY_REGISTRY ?? 'about:blank');

function targetOf(input, options) {
    if (typeof input === 'string' || input instanceof URL) return new URL(input);
    const { protocol = 'https:', hostname, host, port, path = '/' } = { ...input, ...options };
    const address = new URL(`${protocol}//${hostname ?? host}`);
    if (port) address.port = String(port);
    return new URL(path, address);
}
for (const module of [http, https]) {
    const { request } = module;
    module.request = (input, options, callback) => {
        const target = targetOf(input, typeof options === 'function' ? {} : options);
        const inside = target.origin === allowed.origin;
        if (!inside || !target.pathname.startsWith(allowed.pathname))
            throw new Error(`Refused to leave ${allowed.href}`);
        return request.call(module, input, options, callback);
    };
    module.get = (...given) => module.request(...given).end();
}
syncBuiltinESMExports();
