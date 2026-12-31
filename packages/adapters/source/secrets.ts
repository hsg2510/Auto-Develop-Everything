import path from 'node:path';

const known =
    /(?:sk|pk|rk)[_-](?:live|test|proj|ant)[\w-]{6,}|\b(?:AKIA|ASIA)[A-Z\d]{12,}|\bgh[a-z]_\w{16,}|\bglpat-[\w-]{12,}|\bxox[a-z]-[\w-]{8,}|\bAIza[\w-]{20,}|\beyJ[\w-]{8,}\.[\w-]{4,}(?:\.[\w-]*)?|-----BEGIN[^-]*-----|:\/\/[^\s/:@]+:[^\s/@]+@/gu;
const personal = /[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+?\d[\s().-]*){9,}/gu;
const PRIVATE = '[private]';

/** Long text that mixes letters and digits is more likely a key than a word. */
function opaque(word: string): boolean {
    if (word.length < 20 || !/\d/u.test(word) || !/[a-z]/iu.test(word)) return false;
    return (
        !/^[#/]*[\w-]+(?:\/[\w{}:.-]+)+$/u.test(word) &&
        !/^[a-z]+(?:[-_][a-z\d]+){2,}$/iu.test(word)
    );
}
/** Everything that leaves this package passes here, so no key or address of a person does. */
export function safeText(raw: string, max = 200): string {
    return raw
        .normalize('NFKC')
        .replaceAll(known, PRIVATE)
        .replaceAll(personal, PRIVATE)
        .split(/(\s+)/u)
        .map((part) => (/\s/u.test(part) ? ' ' : opaque(part) ? PRIVATE : part))
        .join('')
        .trim()
        .slice(0, max);
}

/** Keeps lines and spaces, so that a sentence can still be found. */
export function masked(text: string): string {
    return text
        .replaceAll(known, PRIVATE)
        .replaceAll(/[\w.+-]+@[\w-]+\.[\w.-]+/gu, PRIVATE)
        .replaceAll(/[^\s'"`=,;()<>[\]{}]{20,}/gu, (word) => (opaque(word) ? PRIVATE : word));
}

const folders = new Set([
    'node_modules',
    'bower_components',
    'dist',
    'build',
    'out',
    'coverage',
    'vendor',
    'target',
    '__pycache__',
    'generated',
    '__generated__',
]);
const confidential =
    /^(?:\.env.*|\.npmrc|\.netrc|\.pgpass|id_[a-z\d]+(?:\.pub)?|.*\.(?:pem|key|p12|pfx|jks|keystore|crt|cer|kdbx)|(?:credentials?|secrets?)(?:[.-].*)?)$/iu;
/** Files that are never opened, whatever they contain. */
export function forbidden(file: string): boolean {
    const parts = file.split('/');
    const name = parts.pop() ?? '';
    // Hidden folders belong to tools, not to the service.
    if (parts.some((part) => folders.has(part) || part.startsWith('.'))) return true;
    return confidential.test(name) || /\.min\.[cm]?js$|\.d\.[cm]?ts$|\.map$/iu.test(name);
}
/** Output of a tool. Nobody wrote it, and its lines say nothing about the project. */
export function generated(text: string): boolean {
    if (/@generated|do not edit/iu.test(text.slice(0, 600))) return true;
    const lines = text.split('\n');
    return lines.some((line) => line.length > 4000) || text.length / lines.length > 400;
}

export type Language = 'code' | 'json' | 'sql' | 'prisma' | 'unsupported' | 'other';
const languages: Readonly<Record<string, Language>> = {
    '.json': 'json',
    '.sql': 'sql',
    '.prisma': 'prisma',
};
const code = /^\.[cm]?[jt]sx?$/u;
const foreign =
    /^\.(?:vue|svelte|astro|py|rb|php|java|kt|kts|scala|go|rs|cs|fs|swift|m|mm|dart|ex|exs|erl|clj|lua|pl|c|cc|cpp|h|hpp|ejs|erb|hbs|pug|twig|cshtml|jsp)$/u;
export function languageOf(file: string): Language {
    const extension = path.posix.extname(file).toLowerCase();
    if (code.test(extension)) return 'code';
    return languages[extension] ?? (foreign.test(extension) ? 'unsupported' : 'other');
}
export function isTest(file: string): boolean {
    return /(?:\.|-|_)(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|tests?|e2e|cypress)\//iu.test(
        file
    );
}
