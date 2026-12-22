import { HttpError } from './router.js';

type Body = Readonly<Record<string, unknown>>;

export function text(body: Body, field: string, limits: { min?: number; max: number }): string {
    const value = body[field];
    if (typeof value !== 'string') throw new HttpError(400, field);
    const { length } = value.trim();
    if (length < (limits.min ?? 0) || length > limits.max) throw new HttpError(400, field);
    return value.trim();
}
export function whole(body: Body, field: string, limits: { min: number; max: number }): number {
    const value = body[field];
    if (typeof value !== 'number' || !Number.isInteger(value)) throw new HttpError(400, field);
    if (value < limits.min || value > limits.max) throw new HttpError(400, field);
    return value;
}
