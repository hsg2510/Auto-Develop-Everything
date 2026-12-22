import ts from 'typescript';
import type { Need } from '@ade/contracts';
import { safeText } from './secrets.js';
import { bare, calleeName, namesIn, type Value } from './values.js';

/** Names by which code usually calls things that a page cannot show. */
const busy =
    /^(?:is|are)?_?(?:loading|busy|submitting|saving|sending|fetching|pending|processing|validating|deleting|updating|creating|working|uploading|refreshing|inflight)$/iu;
const busyWord = /^(?:loading|submitting|saving|sending|fetching|processing|uploading)$/iu;
const page = /^(?:path|pathname|currentpath|location|route|currentroute|hash|url|href)$/iu;
const flags = /^(?:feature|enabled)?_?(?:flags?|features?|experiments?|toggles?)$/iu;
const flagCall =
    /^(?:use)?(?:is|has)?(?:feature|flag|experiment)(?:flag|enabled|on|active|value)?$|^isEnabled$/iu;
const flagName =
    /^(?:VITE_|NEXT_PUBLIC_|REACT_APP_)?(?:FEATURE|FLAG|ENABLE)_\w+$|^(?:VITE_|NEXT_PUBLIC_|REACT_APP_)\w+_ENABLED$/u;
const roles = /^(?:user|my|current)?_?roles?$/iu;
const roleName =
    /^is(admin|manager|owner|staff|editor|operator|moderator|member|reviewer|approver)$/iu;
const roleCall = /^(?:use)?(?:has|is|require|needs?|with|check|only)(?:any)?roles?$/iu;
const permissions =
    /^(?:user|my|current)?_?(?:permissions?|scopes?|grants?|capabilit(?:y|ies)|abilit(?:y|ies)|privileges?|rights)$/iu;
const permissionCall =
    /^(?:use)?(?:can|may|allows?|permits?|(?:has|check|require|needs?)(?:permissions?|access|scopes?))$/iu;
const permissionName = /^can[A-Z]\w+$/u;
const session =
    /^(?:is)?_?(?:current|logged|signed)?_?(?:user|session|account|viewer|me|auth|authenticated|loggedin|signedin|authed|identity|principal)$/iu;
const sessionCall =
    /^(?:is)?(?:authenticated|loggedin|signedin)$|^(?:require|get|current|read|find|load)(?:auth|session|user|login)$|^sessionof$|^userof$/iu;

const last = (names: readonly string[]): string => names.at(-1) ?? '';
export function isBusy(names: readonly string[]): boolean {
    // `plan.pending` belongs to a record and stays as it is.
    return names.length <= 2 && busy.test(last(names));
}
export function isBusyWord(literal: string): boolean {
    return busyWord.test(literal);
}
export function isPageName(names: readonly string[]): boolean {
    return names.some((name) => page.test(name));
}
export function isAddress(literal: string | undefined): literal is string {
    return literal !== undefined && /^#?\/(?!\/)/u.test(literal);
}

function wording(names: readonly string[]): string {
    const plain = names.filter((name) => name !== '{}' && !name.startsWith('$'));
    return safeText(plain.join('.'), 80) || '알 수 없음';
}
function need(kind: Need['kind'], name: string, negated: boolean): Need {
    return { kind, name: safeText(name, 80) || '알 수 없음', value: null, negated };
}
export function dataNeed(names: readonly string[], negated: boolean): Need {
    return { ...need('data', '', negated), name: wording(names) };
}
export function unknownNeed(names: readonly string[], negated: boolean): Need {
    return { ...need('unknown', '', negated), name: wording(names) };
}
type Reading = Pick<Need, 'kind' | 'name'>;
function flagOf(names: readonly string[], literal: string | null): Reading | undefined {
    const name = last(names);
    const listed = names.slice(0, -1).some((item) => flags.test(item));
    if (listed || flagName.test(name)) return { kind: 'flag', name };
    return literal !== null && flags.test(name) ? { kind: 'flag', name: literal } : undefined;
}
function rightOf(names: readonly string[], literal: string | null): Reading | undefined {
    const named = literal ?? wording(names);
    if (names.some((item) => permissions.test(item))) return { kind: 'permission', name: named };
    if (names.some((item) => roles.test(item))) return { kind: 'role', name: named };
    const name = last(names);
    const role = roleName.exec(name)?.[1];
    if (role !== undefined) return { kind: 'role', name: role.toLowerCase() };
    return permissionName.test(name) ? { kind: 'permission', name } : undefined;
}
/** A role, permission, flag or session, as far as names tell. */
export function accessOf(
    names: readonly string[],
    literal: string | null,
    negated: boolean
): Need | undefined {
    const found = flagOf(names, literal) ?? rightOf(names, literal);
    if (found) return need(found.kind, found.name, negated);
    const name = last(names);
    const status = name === 'status' && literal !== null && session.test(last(names.slice(0, -1)));
    if (!session.test(name) && !status) return undefined;
    return need('session', name, negated !== (literal === 'unauthenticated'));
}
/** Text of a value, as far as the code tells. */
type Read = (value: Value) => string | undefined;
function calledFor(value: Value, negated: boolean, read: Read): Need | undefined {
    if (value.kind !== 'code') return undefined;
    const node = bare(value.node);
    if (!ts.isCallExpression(node)) return undefined;
    const name = calleeName(node);
    const literals = node.arguments.flatMap((argument) => {
        const inner = bare(argument);
        const items = ts.isArrayLiteralExpression(inner) ? inner.elements : [inner];
        return items.flatMap((item) => read({ ...value, node: item }) ?? []);
    });
    const wanted = literals.join(' | ');
    if (wanted !== '') {
        if (flagCall.test(name)) return need('flag', wanted, negated);
        if (roleCall.test(name)) return need('role', wanted, negated);
        if (permissionCall.test(name)) return need('permission', wanted, negated);
    }
    return sessionCall.test(name) ? need('session', name, negated) : undefined;
}
/** Names of a plain reference. The names inside of a longer expression belong to its parts. */
function chainOf(value: Value): readonly string[] {
    if (value.kind === 'open') return value.names;
    const node = value.kind === 'code' ? bare(value.node) : undefined;
    if (!node) return [];
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) return namesIn(node);
    // `context.get('flags')`
    const [first] = ts.isCallExpression(node) ? node.arguments : [];
    if (first && ts.isStringLiteralLike(first) && ts.isCallExpression(node))
        return calleeName(node) === 'get' ? [...namesIn(node.expression), first.text] : [];
    if (!ts.isElementAccessExpression(node)) return [];
    const key = node.argumentExpression;
    return [...namesIn(node), ...(ts.isStringLiteralLike(key) ? [key.text] : [])];
}
/** The first step on the way to a value that tells what it stands for. */
export function asked(
    trail: readonly Value[],
    literal: string | null,
    negated: boolean,
    read: Read
): Need | undefined {
    for (const step of trail) {
        const names = chainOf(step);
        const access = names.length > 0 ? accessOf(names, literal, negated) : undefined;
        const found = calledFor(step, negated, read) ?? access;
        if (found) return found;
    }
    return undefined;
}
