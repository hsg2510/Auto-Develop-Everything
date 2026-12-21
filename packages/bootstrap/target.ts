import { lookup } from 'node:dns/promises';
import { BlockList, isIPv6 } from 'node:net';
import type { TargetGuard } from '@ade/ports';

const privateRanges = new BlockList();
for (const [network, bits] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['224.0.0.0', 3],
] as const)
    privateRanges.addSubnet(network, bits);
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
export class NetworkTargetGuard implements TargetGuard {
    async check(url: URL, allowLocal: boolean): Promise<void> {
        const name = url.hostname.replaceAll(/[\[\]]/gu, '');
        if (allowLocal && ['localhost', '127.0.0.1', '::1'].includes(name)) return;
        const answers = await lookup(name, { all: true });
        if (
            answers.length === 0 ||
            answers.some(({ address }) =>
                isIPv6(address) ? !globalV6.check(address, 'ipv6') : privateRanges.check(address)
            )
        )
            throw new Error('Local or private target');
    }
}
