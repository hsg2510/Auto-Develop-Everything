import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { Guard } from './guard.js';
import { Problem, problemOf } from './problem.js';

/** A request as Node.js hands it over, without a connection behind it. */
function asked(headers: IncomingMessage['headers']): IncomingMessage {
    const socket = new Socket();
    Object.defineProperty(socket, 'localPort', { value: 4100 });
    return Object.assign(new IncomingMessage(socket), { headers });
}
const guard = new Guard('right');
const host = '127.0.0.1:4100';
const authorization = 'Bearer right';

describe('the guard of the local server', () => {
    it('answers only to the names of this computer', () => {
        for (const name of [host, 'localhost:4100'])
            expect(() => {
                guard.checkHost(asked({ host: name }));
            }).not.toThrow();
        for (const name of ['shop.test:4100', '127.0.0.1:4101', '127.0.0.1', undefined])
            expect(() => {
                guard.checkHost(asked(name === undefined ? {} : { host: name }));
            }).toThrow(expect.objectContaining({ status: 403, code: 'foreign-host' }));
    });
    it('lets in callers with the token, from its own page or without one', () => {
        for (const headers of [{ host }, { host, origin: 'http://' + host }])
            expect(() => {
                guard.checkCaller(asked({ ...headers, authorization }));
            }).not.toThrow();
        for (const value of [undefined, '', 'Bearer wrong', 'Bearer right ', 'right'])
            expect(() => {
                guard.checkCaller(
                    asked({ host, ...(value === undefined ? {} : { authorization: value }) })
                );
            }).toThrow(expect.objectContaining({ status: 401 }));
    });
    it('refuses other websites even with the token', () => {
        for (const origin of [
            'http://shop.test',
            'null',
            'https://' + host,
            'http://localhost:4100',
        ])
            expect(() => {
                guard.checkCaller(asked({ host, authorization, origin }));
            }).toThrow(expect.objectContaining({ status: 403, code: 'foreign-origin' }));
    });
});
describe('a failure', () => {
    it('is reported without its own text unless that was expected', () => {
        const report = problemOf(new Error('https://shop.test/?token=abc')).report();
        expect(report).toMatchObject({ code: 'internal', retryable: false });
        expect(JSON.stringify(report)).not.toContain('shop.test');
        expect(problemOf(new ZodError([])).status).toBe(400);
        expect(problemOf(new SyntaxError('Unexpected token s')).message).not.toContain(
            'Unexpected'
        );
        expect(problemOf(new Error('Run not found'))).toMatchObject({ status: 404 });
        const known = new Problem(409, 'busy', '바쁨', true);
        expect(problemOf(known)).toBe(known);
    });
});

it('AI-PROVIDER-18 explains the missing Linux sandbox without asking for credentials', () => {
    const problem = problemOf(new Error('MODEL_SANDBOX_UNAVAILABLE'));
    expect(problem).toMatchObject({ status: 409, code: 'model-sandbox-unavailable' });
    expect(problem.message).toContain('/usr/bin/bwrap');
});
