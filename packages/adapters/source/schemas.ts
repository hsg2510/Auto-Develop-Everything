import ts from 'typescript';
import { choicesOf, type Rule } from './checks.js';
import type { Resolver } from './resolver.js';
import { safeText } from './secrets.js';
import { bare, calleeName, literalOf, type Value } from './values.js';

interface Link {
    readonly name: string;
    readonly values: readonly ts.Expression[];
}
/** `z.string().trim().max(40)` as its single calls, first one first. */
function chainOf(node: ts.Expression): readonly Link[] {
    const inner = bare(node);
    if (!ts.isCallExpression(inner)) return [];
    const callee = bare(inner.expression);
    const before = ts.isPropertyAccessExpression(callee) ? chainOf(callee.expression) : [];
    return [...before, { name: calleeName(inner), values: inner.arguments }];
}
const lengths: Readonly<Record<string, string>> = {
    min: 'minlength',
    max: 'maxlength',
    length: 'length',
    nonempty: 'minlength',
};
const numbers: Readonly<Record<string, string>> = {
    min: 'min',
    max: 'max',
    gte: 'min',
    lte: 'max',
};
const loose = new Set(['optional', 'nullish', 'default', 'catch']);
const formats = new Set(['email', 'url', 'uuid', 'int', 'date', 'datetime', 'positive', 'regex']);

/** Limits that a server puts on what it receives. */
export class SchemaReader {
    constructor(private readonly resolver: Resolver) {}

    /** Fields of `z.object({ … })`, also when it is extended later. */
    object(value: Value): readonly Rule[] | undefined {
        const found = this.resolver.resolve(value);
        if (found.kind !== 'code' || !ts.isCallExpression(found.node)) return undefined;
        const { node, env } = found;
        const callee = bare(node.expression);
        const own = /^(?:object|strictObject|looseObject|extend|safeExtend|merge)$/u.test(
            calleeName(node)
        );
        const before = ts.isPropertyAccessExpression(callee)
            ? this.object({ kind: 'code', node: callee.expression, env })
            : undefined;
        if (!own) return before;
        const [first] = this.resolver.arguments(node, env);
        const nested = first && this.object(first);
        const fields = first ? [...this.resolver.entries(first)] : [];
        const rules = fields.flatMap(([field, inner]) => this.#field(field, inner));
        return [...(before ?? []), ...(nested ?? []), ...rules];
    }
    #field(field: string, value: Value): readonly Rule[] {
        const found = this.resolver.resolve(value);
        if (found.kind !== 'code') return [];
        const { env } = found;
        const links = chainOf(found.node);
        const number = links.some(({ name }) => ['number', 'bigint', 'int'].includes(name));
        const required = !links.some(({ name }) => loose.has(name));
        const rules = links.flatMap(({ name, values }): readonly string[] => {
            const key = (number ? numbers : lengths)[name];
            const limit = values[0] && literalOf(this.resolver.of(values[0], env));
            if (key !== undefined) return [key + '=' + (limit ?? '1')];
            if (name === 'enum' || name === 'nativeEnum')
                return choicesOf(this.resolver, values[0], env);
            return formats.has(name) ? [name] : [];
        });
        const name = safeText(field);
        return [...(required ? ['required'] : []), ...rules].map((rule) => ({ field: name, rule }));
    }
}
