import { describe, expect, it } from 'vitest';
import {
    homeOf,
    permitted,
    publicPath,
    routeOf,
    serves,
    showsAddress,
    tokensOf,
} from './addresses.js';
import { Placeholders } from './placeholders.js';
import { SignalLog } from './signals.js';
import { occurrences, passageOf, solid, whole } from './text.js';

function hide(text: string): string {
    return text.replaceAll('qa12ab34', '{{unique}}');
}

describe('addresses', () => {
    const local = homeOf('http://localhost:3000/#token=abc');
    const remote = homeOf('https://staging.example.com/app');
    it.each([
        [local, 'POST', 'http://localhost:3000/api', true],
        [local, 'POST', 'http://127.0.0.1:4000/api', true],
        [local, 'DELETE', 'http://api.localhost:4000/', true],
        [local, 'PUT', 'http://[::1]:4000/', true],
        [local, 'POST', 'https://api.example.com/', false],
        [local, 'GET', 'https://fonts.example.com/', true],
        [remote, 'POST', 'https://staging.example.com/api', true],
        [remote, 'POST', 'http://localhost:4000/', false],
        [remote, 'POST', 'http://staging.example.com/', false],
        [remote, 'OPTIONS', 'https://api.example.com/', true],
        [local, 'POST', 'http://localhost.example.com/', false],
    ])('allows changes only where the test environment is: %#', (home, method, url, allowed) => {
        expect(permitted(home, method, new URL(url))).toBe(allowed);
    });
    it('judges sockets like requests', () => {
        expect(serves(remote, new URL('wss://staging.example.com/live'))).toBe(true);
        expect(serves(remote, new URL('wss://other.example.com/live'))).toBe(false);
        expect(serves(local, new URL('ws://127.0.0.1:9000/'))).toBe(true);
    });
    it('finds access tokens in the query and in the hash', () => {
        expect(tokensOf('http://h/?token=abcdef&tab=overview')).toEqual(['abcdef', 'abcdef']);
        expect(tokensOf('http://h/#access_token=a%2Bbcdef')).toEqual(['a+bcdef', 'a%2Bbcdef']);
        expect(tokensOf('http://h/#/start?session=s3cret99')).toContain('s3cret99');
        expect(tokensOf('http://h/#k3y9x7q2')).toContain('k3y9x7q2');
        expect(tokensOf('http://me:pa%20ss@h/')).toEqual(['pa%20ss', 'pa ss']);
        expect(tokensOf('http://h/#/runs')).toEqual([]);
        expect(tokensOf('http://h/#overview')).toEqual([]);
    });
    it.each([
        ['http://h/todos?filter=done#/a', '/todos?filter=done#/a'],
        ['http://h/todos?filter=done&token=1', '/todos'],
        ['http://h/#token=abcdef', '/'],
        ['http://h/#/runs?token=abc', '/#/runs'],
        ['http://h/#abcdef99', '/'],
        ['http://h/?x=abcdef99', '/'],
    ])('shows %s as %s', (url, path) => {
        expect(publicPath(url, ['abcdef99'])).toBe(path);
    });
    it.each([
        ['/todos/?page=2', '/todos', true],
        ['/todos?page=2', '/todos?page=2', true],
        ['/todos?page=3', '/todos?page=2', false],
        ['/#/', '/', true],
        ['/#/runs', '/', false],
        ['/#/runs?x=1', '/#/runs', true],
        ['/%ED%95%A0%EC%9D%BC', '/할일', true],
        ['/todos/1', '/todos', false],
    ])('compares %s with %s', (actual, wanted, same) => {
        expect(showsAddress('http://h' + actual, wanted, 'http://h')).toBe(same);
    });
    it.each([
        ['/api/v1/todos/42', '/api/v1/todos/:id'],
        ['/api/todos/0b8f3c52-7a1e-4d52-9d51-6d1f0a3c9a11/done', '/api/todos/:id/done'],
        ['/api/items/item-7', '/api/items/item-:id'],
        ['/api/lists/qa12ab34', '/api/lists/{{unique}}'],
        ['/api/oauth2/clh3k2j4h0000qwer1234', '/api/oauth2/:id'],
    ])('describes %s without single entries', (path, route) => {
        expect(routeOf(new URL('http://h' + path), hide)).toBe(route);
    });
});

describe('placeholders', () => {
    const words = new Placeholders({
        unique: 'qa12ab34',
        account: { id: 'demo@example.com', secret: `p"a'ss` },
        tokens: ['tok-abc-123'],
    });
    it('fills in known placeholders only', () => {
        expect(words.fill('{{unique}} {{account.id}} {{other}}')).toBe(
            'qa12ab34 demo@example.com {{other}}'
        );
        expect(words.fill('/{{account.id}}', encodeURIComponent)).toBe('/demo%40example.com');
    });
    it('puts them back in every spelling and never shows a secret', () => {
        expect(words.hide(String.raw`'a "p\"a''ss" b' p"a'ss p%22a'ss`)).toBe(
            `'a "{{account.secret}}" b' {{account.secret}} {{account.secret}}`
        );
        expect(words.hide('demo%40example.com tok-abc-123')).toBe('{{account.id}} [secret]');
        const nested = new Placeholders({
            unique: 'account',
            account: { id: 'demo1234@x', secret: 'demo1234' },
            tokens: [],
        });
        expect(nested.hide('demo1234@x account')).toBe('{{account.secret}}@x {{unique}}');
        expect(nested.fill(nested.hide('demo1234@x account'))).toBe('demo1234@x account');
    });
    it('says when a text needs an account that nobody has', () => {
        const none = new Placeholders({ unique: 'u', account: undefined, tokens: [] });
        expect(none.fill('{{account.id}}')).toBeUndefined();
        expect(none.target({ role: 'row', name: '', inside: '{{account.id}}' })).toBeUndefined();
        expect(none.fill('{{unique}}')).toBe('u');
    });
});

describe('text', () => {
    it('accepts both readings where two elements meet', () => {
        const text = passageOf('남은 \u0001할 일\u0001\u00013\u0001개\n 완료');
        for (const wanted of ['할 일 3개 완료', '할 일3개', '할 일 3 개', '남은  할\u00A0일'])
            expect(occurrences(text, wanted)).toBe(1);
        expect(occurrences(text, '할일')).toBe(0);
        expect(occurrences(passageOf('a.a.a.a'), 'a.a')).toBe(2);
        expect(occurrences(passageOf('한글'.normalize('NFD')), '한글')).toBe(1);
        expect(occurrences({ raw: 'Save', shown: 'SAVE' }, 'SAVE')).toBe(1);
    });
    it('separates parts that cannot be seen now', () => {
        const text = passageOf('a \u0002b\u0003 c');
        expect(occurrences(solid(text), 'b')).toBe(0);
        expect(occurrences(whole(text), 'b')).toBe(1);
    });
});

describe('signals', () => {
    it('keeps repeated errors once and leaves out what the adapter caused', () => {
        const log = new SignalLog((text) => text.replaceAll('pw', '***'));
        log.pageError('pw is wrong\n    at line 3');
        log.pageError('pw is wrong');
        log.pageError('ResizeObserver loop completed with undelivered notifications.');
        log.pageError('x'.repeat(500));
        expect(log.all.map(({ detail }) => detail)).toEqual(['*** is wrong', 'x'.repeat(300)]);
        log.writeBlocked('POST api.example.com');
        log.pageError('Failed to fetch');
        expect(log.all).toHaveLength(3);
    });
});
