/** One message of an event stream. */
export interface Frame {
    readonly event: string;
    readonly data: string;
    readonly id: number | null;
}
function parse(block: string): Frame {
    const fields = new Map(
        block.split('\n').map((line) => {
            const colon = line.indexOf(': ');
            return [line.slice(0, colon), line.slice(colon + 2)] as const;
        })
    );
    const id = fields.get('id');
    return {
        event: fields.get('event') ?? 'message',
        data: fields.get('data') ?? '',
        id: id === undefined ? null : Number(id),
    };
}
/** Puts messages together again that the network delivered in pieces. */
export class FrameReader {
    #rest = '';
    push(text: string): readonly Frame[] {
        const blocks = (this.#rest + text).split('\n\n');
        this.#rest = blocks.pop() ?? '';
        return blocks.map((block) => parse(block));
    }
}
