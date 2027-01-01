import type { BrowserQaCard, ExploreAction } from '@ade/contracts';

/** Path of a screen without its query. Steps such as `..` are resolved first. */
function placeOf(path: string): string {
    const { pathname, hash } = new URL(path, 'http://service.invalid');
    const [screen = ''] = hash.startsWith('#/') ? hash.split('?') : [];
    return pathname + screen;
}
/** Whether a screen is one of the allowed ones or lies below it. */
export function inScope({ allow }: Pick<BrowserQaCard, 'allow'>, path: string): boolean {
    const place = placeOf(path);
    return allow.paths.some((allowed) => {
        const root = placeOf(allowed).replace(/\/$/u, '');
        return place === root || place.startsWith(root + '/') || place.startsWith(root + '#');
    });
}
/** Why an action may not be carried out. */
export function outOfScope(card: BrowserQaCard, { id, steps }: ExploreAction): string | undefined {
    const allowed: readonly string[] = card.allow.steps;
    const kind = steps.find((step) => !allowed.includes(step.kind))?.kind;
    if (kind !== undefined) return `allow.steps에 없는 조작입니다: ${id} (${kind})`;
    const outside = steps.some((step) => step.kind === 'open' && !inScope(card, step.path));
    return outside ? `allow.paths 밖의 화면을 여는 행동입니다: ${id}` : undefined;
}
