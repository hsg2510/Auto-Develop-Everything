/**
 * Whether the browser gave up on a page that no longer answers. That says something about this
 * page only, so the rest of a run goes on. Any other failure of the browser ends the run.
 */
export function isStuck(error: unknown): boolean {
    return error instanceof Error && error.message === 'page-unavailable';
}
