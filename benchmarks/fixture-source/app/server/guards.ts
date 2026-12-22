import { HttpError, type Handler } from './router.js';

export function requireRole(...roles: readonly string[]): Handler {
    return ({ visitor }) => {
        if (!roles.includes(visitor.role)) throw new HttpError(403, '맡은 분만 볼 수 있습니다');
        return null;
    };
}
export function requireFlag(flag: string): Handler {
    return ({ visitor }) => {
        if (!visitor.flags.includes(flag)) throw new HttpError(404, '아직 열지 않았습니다');
        return null;
    };
}
