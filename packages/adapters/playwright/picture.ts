import { inflateSync } from 'node:zlib';

/** Pixels as three bytes each, row by row. Lives in memory only. */
export interface Picture {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array;
}
const MAX_PIXELS = 4_000_000;
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paeth(left: number, up: number, corner: number): number {
    const estimate = left + up - corner;
    const a = Math.abs(estimate - left);
    const b = Math.abs(estimate - up);
    const c = Math.abs(estimate - corner);
    if (a <= b && a <= c) return left;
    return b <= c ? up : corner;
}
function predicted(filter: number, left: number, up: number, corner: number): number {
    if (filter === 0) return 0;
    if (filter === 1) return left;
    if (filter === 2) return up;
    if (filter === 3) return (left + up) >> 1;
    if (filter === 4) return paeth(left, up, corner);
    throw new Error('unsupported picture');
}
/** Undoes the prediction that PNG applies to each row. */
function restore(raw: Uint8Array, stride: number, size: number): void {
    for (let start = 1; start < raw.length; start += stride + 1) {
        const filter = raw[start - 1] ?? 0;
        for (let i = start; i < start + stride; i++) {
            const above = i - stride - 1;
            const inside = i - start >= size;
            const left = inside ? (raw[i - size] ?? 0) : 0;
            const up = above > 0 ? (raw[above] ?? 0) : 0;
            const corner = inside && above > 0 ? (raw[above - size] ?? 0) : 0;
            raw[i] = (raw[i] ?? 0) + predicted(filter, left, up, corner);
        }
    }
}
function chunks(file: Buffer): { readonly header: Buffer; readonly body: Buffer } {
    const parts: Buffer[] = [];
    let header: Buffer | undefined;
    for (let at = signature.length; at + 8 <= file.length; ) {
        const length = file.readUInt32BE(at);
        const type = file.toString('latin1', at + 4, at + 8);
        const content = file.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR') header = content;
        if (type === 'IDAT') parts.push(content);
        at += length + 12;
    }
    if (header?.length !== 13) throw new Error('unsupported picture');
    return { header, body: Buffer.concat(parts) };
}

/** Reads the kind of PNG that the browser writes: eight bits per channel, not interlaced. */
export function decodePng(bytes: Uint8Array): Picture {
    const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (!file.subarray(0, signature.length).equals(signature))
        throw new Error('unsupported picture');
    const { header, body } = chunks(file);
    const width = header.readUInt32BE(0);
    const height = header.readUInt32BE(4);
    const size = header[9] === 6 ? 4 : 3;
    const plain = header[8] === 8 && (header[9] === 2 || header[9] === 6) && header[12] === 0;
    if (!plain || width * height === 0 || width * height > MAX_PIXELS)
        throw new Error('unsupported picture');
    const stride = width * size;
    const raw = new Uint8Array(inflateSync(body, { maxOutputLength: (stride + 1) * height }));
    if (raw.length !== (stride + 1) * height) throw new Error('unsupported picture');
    restore(raw, stride, size);
    const data = new Uint8Array(width * height * 3);
    for (let pixel = 0; pixel < width * height; pixel++) {
        const from = pixel * size + Math.floor(pixel / width) + 1;
        for (let c = 0; c < 3; c++) data[pixel * 3 + c] = raw[from + c] ?? 0;
    }
    return { width, height, data };
}

/** Largest difference of one colour channel. */
export function contrast({ data }: Picture, a: number, b: number): number {
    let most = 0;
    for (let c = 0; c < 3; c++)
        most = Math.max(most, Math.abs((data[a * 3 + c] ?? 0) - (data[b * 3 + c] ?? 0)));
    return most;
}
/** Marks the pixels that differ. Undefined when nothing does. */
export function changes(before: Picture, after: Picture): Uint8Array | undefined {
    const marks = new Uint8Array(after.width * after.height);
    if (before.width !== after.width || before.height !== after.height) return marks.fill(1);
    let count = 0;
    for (const [i, value] of after.data.entries()) {
        if (value === before.data[i]) continue;
        marks[Math.floor(i / 3)] = 1;
        count++;
    }
    return count === 0 ? undefined : marks;
}
export function toneAt({ data }: Picture, pixel: number): string {
    return '#' + Buffer.from(data.subarray(pixel * 3, pixel * 3 + 3)).toString('hex');
}
