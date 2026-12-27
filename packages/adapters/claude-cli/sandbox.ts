import { confinable, confine, inFolder, installed, type Launch } from '@ade/model-cli';
import { TOKEN } from './token.js';

/** Without its home folder Claude finds no settings, and the token is all that it can sign in with. */
export async function isolated<T>(run: (launch: Launch) => Promise<T>, token: string): Promise<T> {
    if (!confinable()) throw new Error('No isolation on this system');
    const bin = installed('claude');
    if (bin === undefined) throw new Error('Claude is not installed');
    return inFolder((cwd) => {
        const env = {
            [TOKEN]: token,
            CLAUDE_CODE_TMPDIR: cwd,
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            DISABLE_AUTOUPDATER: '1',
        };
        return run(confine({ cwd, bin, env }));
    });
}
