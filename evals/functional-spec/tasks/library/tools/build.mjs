import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import steps from './steps.mjs';
const here = import.meta.dirname;
const repo = '/Users/user/Desktop/Auto-Develop-Everything/.claude/worktrees/functional-spec-skill';
const out = path.join(repo, 'evals/functional-spec/tasks/library/steps');
const src = path.join(here, 'src'), pretty = path.join(here, 'pretty');
const walk = (folder, at = '') => readdirSync(path.join(folder, at)).flatMap((name) => { const file = path.join(at, name); return statSync(path.join(folder, file)).isDirectory() ? walk(folder, file) : [file]; });
rmSync(src, { recursive: true, force: true }); rmSync(pretty, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true });
cpSync(path.join(here, 'base'), src, { recursive: true });
const read = (file) => readFileSync(path.join(src, file), 'utf8');
const t = {
    write(file, text) { mkdirSync(path.dirname(path.join(src, file)), { recursive: true }); writeFileSync(path.join(src, file), text); },
    sub(file, find, put) { const parts = read(file).split(find); if (parts.length !== 2) throw new Error(`${file}: ${parts.length - 1} × ${find}`); t.write(file, parts.join(put)); },
    append(file, text) { t.write(file, read(file) + text); },
    cut(file, from, to) { const text = read(file); const a = text.indexOf(from), b = text.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`cut ${file} ${from}`); t.write(file, text.slice(0, a) + text.slice(b)); },
    split(file, folder, groups) {
        const text = read(file); const depth = path.relative(folder, 'server') + '/';
        const imports = [...text.matchAll(/^import \{ (.+) \} from '\.\/(.+)';$/gmu)];
        const start = text.search(/^(export )?function /mu);
        const pieces = Object.fromEntries(text.slice(start).split(/(?=^(?:export )?function )/mu).map((piece) => [/function (\w+)/u.exec(piece)[1], piece]));
        const barrel = [];
        for (const [name, functions] of Object.entries(groups)) {
            const body = functions.map((one) => pieces[one]).join('');
            const used = imports.map(([, names, from]) => [names.split(', ').filter((one) => new RegExp(['form', 'table', 'button', 'list'].includes(one) ? `\\b${one}\\(` : `\\b${one}\\b`, 'u').test(body)), from]).filter(([names]) => names.length > 0);
            t.write(`${folder}/${name}.mjs`, used.map(([names, from]) => `import { ${names.join(', ')} } from '${depth}${from}';\n`).join('') + '\n' + body);
            barrel.push(`export { ${functions.filter((one) => pieces[one].startsWith('export')).join(', ')} } from './${path.relative('server', folder)}/${name}.mjs';\n`);
        }
        t.write(file, barrel.join(''));
    },
};
function emit(name, message) {
    const next = path.join(here, 'next'); rmSync(next, { recursive: true, force: true }); cpSync(src, next, { recursive: true });
    execFileSync('node', [path.join(repo, 'node_modules/prettier/bin/prettier.cjs'), '--no-config', '--log-level', 'warn', '--ignore-path', '/dev/null', '--print-width', '100', '--tab-width', '4', '--single-quote', '--trailing-comma', 'es5', '--write', path.join(next, 'server'), path.join(next, 'docs'), path.join(next, 'README.md')], { cwd: next });
    for (const file of walk(next)) {
        const text = readFileSync(path.join(next, file), 'utf8'); const old = path.join(pretty, file);
        if (existsSync(old) && readFileSync(old, 'utf8') === text) continue;
        for (const place of [old, path.join(out, name, 'files', file)]) { mkdirSync(path.dirname(place), { recursive: true }); writeFileSync(place, text); }
    }
    writeFileSync(path.join(out, name, 'message.txt'), message + '\n');
}
emit('01-base', '도서관 앱과 기능명세서');
for (const { name, message, run } of steps) { run(t); emit(name, message); }
const count = (folder) => walk(path.join(folder, 'server')).reduce((sum, file) => sum + readFileSync(path.join(folder, 'server', file), 'utf8').split('\n').length - 1, 0);
console.log('base', count(path.join(out, '01-base/files')), 'final', count(pretty), 'files', walk(path.join(pretty, 'server')).length);
