import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Problem } from './problem.js';

/** Lets in only programs that know the token, from pages that this server delivered. */
export class Guard {
    readonly #token: Buffer;
    constructor(token: string) {
        this.#token = Buffer.from('Bearer ' + token);
    }
    /** A foreign name for this address would let another website read the answers. */
    checkHost({ headers, socket }: IncomingMessage): void {
        const port = String(socket.localPort);
        if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(headers.host ?? ''))
            throw new Problem(403, 'foreign-host', '이 컴퓨터의 주소로만 접속할 수 있습니다.');
    }
    /** Expects an accepted host. */
    checkCaller({ headers }: IncomingMessage): void {
        const { origin, host } = headers;
        if (origin !== undefined && origin !== 'http://' + String(host))
            throw new Problem(403, 'foreign-origin', '다른 사이트에서는 호출할 수 없습니다.');
        const given = Buffer.from(headers.authorization ?? '');
        if (given.length !== this.#token.length || !timingSafeEqual(given, this.#token))
            throw new Problem(
                401,
                'unauthorized',
                '접속 권한이 없습니다. 터미널에 표시된 주소로 다시 여세요.'
            );
    }
}
