import { deflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { Album, type Sighting } from './album.js';
import { changes, decodePng, toneAt, type Picture } from './picture.js';
import { segment } from './segment.js';
import { colorName, placeName } from './wording.js';

type Paint = (x: number, y: number) => readonly [number, number, number];
function paint(width: number, height: number, color: Paint): Picture {
    const data = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++)
        data.set(color(i % width, Math.floor(i / width)), i * 3);
    return { width, height, data };
}
function chunk(type: string, body: Uint8Array): Buffer {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    return Buffer.concat([length, Buffer.from(type, 'latin1'), body, Buffer.alloc(4)]);
}
/** Writes each row with another filter, so that every one is read once. */
function encode({ width, height, data }: Picture, channels: 3 | 4): Buffer {
    const at = (x: number, y: number, c: number) => {
        if (x < 0 || y < 0) return 0;
        return c === 3 ? 255 : data[(y * width + x) * 3 + c]!;
    };
    const rows: number[] = [];
    for (let y = 0; y < height; y++) {
        const filter = y % 5;
        rows.push(filter);
        for (let x = 0; x < width; x++)
            for (let c = 0; c < channels; c++) {
                const [a, b, d] = [at(x - 1, y, c), at(x, y - 1, c), at(x - 1, y - 1, c)];
                const p = a + b - d;
                const order = [a, b, d].toSorted((m, n) => Math.abs(p - m) - Math.abs(p - n));
                const guess = [0, a, b, (a + b) >> 1, order[0]!][filter]!;
                rows.push((at(x, y, c) - guess) & 255);
            }
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
    const body = deflateSync(Buffer.from(rows));
    const parts = [chunk('IHDR', header), chunk('IDAT', body.subarray(0, 9))];
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        ...parts,
        chunk('IDAT', body.subarray(9)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}
const floor = [244, 241, 234] as const;
function inside(x: number, y: number, [left, top, width, height]: readonly number[]): boolean {
    return x >= left! && y >= top! && x < left! + width! && y < top! + height!;
}

it.each([3, 4] as const)('reads all filters of a PNG with %i channels', (channels) => {
    const picture = paint(11, 12, (x, y) => [(x * 23) % 256, (y * 41) % 256, (x * y * 7) % 256]);
    expect(decodePng(encode(picture, channels))).toEqual(picture);
});
it('refuses anything else', () => {
    const png = encode(
        paint(2, 2, () => floor),
        3
    );
    expect(() => decodePng(Buffer.from('GIF89a'))).toThrow('unsupported picture');
    expect(() => decodePng(png.with(24, 16))).toThrow('unsupported picture');
    expect(() => decodePng(png.with(28, 1))).toThrow('unsupported picture');
    const huge = Buffer.from(png);
    huge.writeUInt32BE(90_000, 16);
    huge.writeUInt32BE(90_000, 20);
    expect(() => decodePng(huge)).toThrow('unsupported picture');
});
it('finds shapes, but no lines, letters or background', () => {
    const picture = paint(300, 200, (x, y) => {
        if (inside(x, y, [20, 20, 60, 40])) return [200, 40, 40];
        if (Math.hypot(x - 150, y - 60) < 25) return [40, 80, 200];
        // A ring: its middle is not part of it.
        const ring = Math.hypot(x - 230, y - 130);
        if (ring < 40 && ring > 24) return [30, 150, 80];
        if (x === 10 || y === 190 || inside(x, y, [100, 150, 4, 12])) return [0, 0, 0];
        // Barely brighter than the floor.
        if (inside(x, y, [30, 110, 50, 40])) return [255, 255, 250];
        return floor;
    });
    const { shapes, blank } = segment(picture);
    const boxes = shapes.map(({ x, y, width, height }) => [x, y, width, height]);
    expect(boxes).toContainEqual([20, 20, 60, 40]);
    expect(boxes).toContainEqual([126, 36, 49, 49]);
    expect(boxes).toContainEqual([191, 91, 79, 79]);
    expect(boxes).toContainEqual([30, 110, 50, 40]);
    // The hole of the ring and both strips behind the lines can be something of their own.
    expect(shapes).toHaveLength(7);
    const ring = shapes.find(({ x }) => x === 191)!;
    expect(toneAt(picture, ring.center)).toBe('#1e9650');
    expect(toneAt(picture, blank!.center)).toBe('#f4f1ea');
});
function lamp(steep: number): Picture {
    return paint(240, 160, (x, y) => {
        const light = Math.max(0, 1 - Math.hypot(x - 120, y - 80) / 50) ** steep;
        return [16 + light * 230, 18 + light * 160, 30 + light * 40];
    });
}
it('keeps a shaded shape in one piece', () => {
    for (const steep of [0.7, 1, 2]) {
        const { shapes } = segment(lamp(steep));
        expect(shapes).toHaveLength(1);
        const { x, y, width, height } = shapes[0]!;
        expect(Math.hypot(x + width / 2 - 120, y + height / 2 - 80)).toBeLessThan(3);
    }
});
it('finds the empty spot beside a shape that fades into the background', () => {
    // The largest free area is around the lamp, which has no outline of its own.
    for (const steep of [0.7, 1, 2]) {
        const { shapes, blank } = segment(lamp(steep));
        const { x, y, width, height } = shapes[0]!;
        const [left, top] = [blank!.center % 240, Math.floor(blank!.center / 240)];
        const beside = left < x || left >= x + width || top < y || top >= y + height;
        expect(beside).toBe(true);
    }
});
function passing(left: number): Picture {
    return paint(200, 100, (x, y) => {
        if (inside(x, y, [left, 40, 30, 30])) return [200, 40, 40];
        return inside(x, y, [150, 10, 30, 30]) ? [40, 80, 200] : floor;
    });
}
it('leaves out what moves', () => {
    const moved = changes(passing(20), passing(26));
    expect(changes(passing(20), passing(20))).toBeUndefined();
    const { shapes } = segment(passing(26), moved);
    expect(shapes.map(({ x }) => x)).toContain(150);
});

function seen(x: number, y: number, size = 0.1, kind: Sighting['kind'] = 'shape'): Sighting {
    const area = { x, y, width: size, height: size };
    return { kind, area, point: { x: x + size / 2, y: y + size / 2 }, tone: '#112233' };
}
it('recognizes a highlighted shape and keeps shapes behind something that moves', () => {
    const memory = new Album().of('c_1');
    const [first, other] = memory.recognize([seen(0.2, 0.2), seen(0.6, 0.6)]);
    expect(memory.recognize([{ ...seen(0.19, 0.19, 0.12), tone: '#ffffff' }])).toEqual([first]);
    expect(memory.recognize([seen(0.6, 0.6)])).toEqual([other]);
    memory.disturb({ x: 0.25, y: 0.25 });
    // Another shape at the place of the disturbance would be the moving thing itself.
    expect(memory.recognize([seen(0.24, 0.24, 0.02)])).toEqual([first]);
    expect([memory.steady(first!), memory.steady(other!)]).toEqual([false, true]);
});
it('takes the empty part of a surface for one place, wherever it is measured', () => {
    const memory = new Album().of('c_2');
    const [blank] = memory.recognize([seen(0.1, 0.1, 0.5, 'blank')]);
    expect(memory.recognize([seen(0.4, 0.4, 0.3, 'blank')])).toEqual([blank]);
});
it('names colours and places', () => {
    const tones = ['#c82828', '#2850c8', '#1e9650', '#ffffff', '#111111', '#808080', '#f2c230'];
    expect(tones.map((tone) => colorName(tone))).toEqual([
        '빨간',
        '파란',
        '초록',
        '흰',
        '검은',
        '회색',
        '노란',
    ]);
    expect(placeName({ x: 0.1, y: 0.2, width: 0.2, height: 0.1 })).toBe('20%, 25%');
});
it('measures a large picture quickly enough for every observation', () => {
    const picture = paint(1200, 800, (x, y) =>
        x % 200 > 40 && y % 200 > 60 ? [40, (x / 200) << 5, 200] : floor
    );
    // Time on the processor. On a busy computer most of the time is spent waiting for it.
    const start = process.cpuUsage();
    expect(segment(picture).shapes).toHaveLength(24);
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(1500);
});
