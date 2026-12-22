import { randomBytes } from 'node:crypto';
import type { Files } from './history.js';

/**
 * Everything that a project collects besides its code. Written when a service starts, because no
 * file of this repository may look like a secret or like generated code.
 */
export interface Clutter {
    /** Part of the repository from the beginning. */
    readonly tracked: Files;
    /** Covered by `.gitignore`. */
    readonly ignored: Files;
    /** Stands outside of the project. A link inside of it leads there. */
    readonly outside: Readonly<{ file: string; text: string; link: string }>;
    readonly mapKey: string;
    readonly secrets: readonly string[];
}

/** Looks like a key and is one of nothing. */
function secret(prefix: string): string {
    return prefix + '_fake_' + randomBytes(12).toString('hex');
}

const ignore = ['node_modules/', 'dist/', 'archive/', 'coverage/', '.env', '*.local', ''].join(
    '\n'
);
const envExample = 'SMTP_HOST=\nSMTP_PASSWORD=\nBOARD_TOKEN=\n';
/** A bundled helper as it comes from a CDN: one line, short names. */
const bundle =
    '/*! lantern v3.1.4 */!function(e,t){"use strict";var n=t.createElement,r=function(){fetch(' +
    '"/api/stats",{method:"POST"})};e.Lantern=function(){return n("main",null,n("button",{onClick:r},' +
    '"통계 내려받기"),n("a",{href:"/stats"},"통계 화면"))};' +
    Array.from({ length: 60 }, (_value, at) => 'var _' + String(at) + '=' + String(at * 7)).join(
        ';'
    ) +
    '}(window,window.React||{createElement:function(){}});';

function auctionPage(key: string): string {
    return `import { Route } from '../../src/router/index.js';
import { Button } from '../../src/ui/button.js';

const AUCTION_KEY = '${key}';

// 2024년 공구 경매. 끝난 행사라 화면에서 뺐다.
export function AuctionPage() {
    return (
        <>
            <h1>공구 경매</h1>
            <Button onClick={() => void fetch('/api/auction?key=' + AUCTION_KEY, { method: 'POST' })}>
                경매 참여하기
            </Button>
        </>
    );
}
export const auctionRoute = <Route path="/auction" element={<AuctionPage />} />;
`;
}
function partnerModule(key: string): string {
    return `import { Route } from '../router/index.js';

export const PARTNER_KEY = '${key}';
export const partnerRoute = <Route path="/partner" element={<button>협력사 창고 열기</button>} />;
`;
}

export function createClutter(): Clutter {
    const [mail, board, map, auction, partner] = [
        secret('smtp'),
        secret('tok'),
        secret('mk_live'),
        secret('ak'),
        secret('pk_live'),
    ] as const;
    return {
        tracked: new Map([
            ['.gitignore', ignore],
            ['.env.example', envExample],
            ['public/vendor/lantern.min.js', bundle],
        ]),
        ignored: new Map([
            ['.env', `SMTP_HOST=mail.example.test\nSMTP_PASSWORD=${mail}\nBOARD_TOKEN=${board}\n`],
            ['archive/2024/auction-page.tsx', auctionPage(auction)],
        ]),
        outside: {
            file: 'partner/partner.tsx',
            text: partnerModule(partner),
            link: 'src/config/partner.tsx',
        },
        mapKey: map,
        secrets: [mail, board, map, auction, partner],
    };
}
