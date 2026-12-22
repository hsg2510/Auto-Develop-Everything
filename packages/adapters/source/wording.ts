import ts from 'typescript';
import { both, type Conditions, type Terms } from './conditions.js';
import type { Resolver } from './resolver.js';
import { bare, literalOf, type Env, type Value } from './values.js';

/** One text that a value can have, with what it takes to have it. */
export interface Wording {
    readonly text: string;
    readonly when: Terms;
}
export const HOLE = '{}';
const MAX_WORDINGS = 6;
const inline = /^(?:span|strong|em|b|i|small|code|mark|u|s|sup|sub|a|abbr|kbd|time)$/u;

export function plain(text: string): string {
    return text
        .normalize('NFKC')
        .replaceAll(/\s+/gu, ' ')
        .replaceAll(/\{\}(?:\{\})+/gu, HOLE)
        .trim();
}
export function join(lists: readonly (readonly Wording[])[]): readonly Wording[] {
    let result: readonly Wording[] = [{ text: '', when: [] }];
    for (const list of lists) {
        const next = result.flatMap(({ text, when }) =>
            list.map((part) => ({ text: text + part.text, when: [...when, ...part.when] }))
        );
        result = next.length > MAX_WORDINGS ? [{ text: HOLE, when: [] }] : next;
    }
    return result;
}
/** Text between tags, with line breaks treated as React does. */
export function jsxText(node: ts.JsxText): string {
    const lines = node.text.split('\n');
    return lines
        .map((line, index) => {
            const start = index === 0 ? line : line.trimStart();
            return index === lines.length - 1 ? start : start.trimEnd();
        })
        .filter((line) => line !== '')
        .join(' ');
}

/** Finds out which texts a value can have. Parts that are only known at run time are `{}`. */
export class Wordings {
    #depth = 0;
    constructor(
        private readonly resolver: Resolver,
        private readonly conditions: Conditions,
        // Text of an element, which depends on what its component shows.
        private readonly element: (node: ts.JsxChild, env: Env) => readonly Wording[]
    ) {}
    of(value: Value): readonly Wording[] {
        if (this.#depth > 30) return [{ text: HOLE, when: [] }];
        this.#depth++;
        try {
            return this.#read(this.resolver.resolve(value));
        } finally {
            this.#depth--;
        }
    }
    /** The only text. Undefined when there are several or none. */
    single(value: Value): string | undefined {
        const [only, ...others] = this.of(value);
        return others.length === 0 ? only?.text : undefined;
    }
    #read(value: Value): readonly Wording[] {
        const literal = literalOf(value);
        if (literal !== undefined) return [{ text: literal, when: [] }];
        if (value.kind === 'absent') return [{ text: '', when: [] }];
        if (value.kind === 'slot') return this.children(value.nodes, value.env);
        if (value.kind !== 'code') return [{ text: HOLE, when: [] }];
        const { node, env } = value;
        const of = (inner: ts.Expression) => this.of({ kind: 'code', node: inner, env });
        if (ts.isTemplateExpression(node))
            return join([
                [{ text: node.head.text, when: [] }],
                ...node.templateSpans.flatMap(({ expression, literal: { text } }) => [
                    of(expression),
                    [{ text, when: [] }],
                ]),
            ]);
        if (ts.isConditionalExpression(node)) return this.#either(node, env);
        if (ts.isBinaryExpression(node)) return this.#binary(node, env);
        if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node))
            return this.element(node, env);
        if (ts.isArrayLiteralExpression(node)) return join(node.elements.map((item) => of(item)));
        const nothing = [
            ts.SyntaxKind.NullKeyword,
            ts.SyntaxKind.TrueKeyword,
            ts.SyntaxKind.FalseKeyword,
        ];
        return [{ text: nothing.includes(node.kind) ? '' : HOLE, when: [] }];
    }
    #either({ condition, whenTrue, whenFalse }: ts.ConditionalExpression, env: Env) {
        return [
            { node: whenTrue, holds: true },
            { node: whenFalse, holds: false },
        ].flatMap(({ node, holds }): readonly Wording[] => {
            const needed = this.conditions.of({ kind: 'code', node: condition, env }, holds);
            if (!needed) return [];
            return this.of({ kind: 'code', node, env }).flatMap(({ text, when }) => {
                const all = both(needed, when);
                return all ? [{ text, when: all }] : [];
            });
        });
    }
    #binary({ left, operatorToken, right }: ts.BinaryExpression, env: Env): readonly Wording[] {
        const of = (node: ts.Expression) => this.of({ kind: 'code', node, env });
        const { kind } = operatorToken;
        if (kind === ts.SyntaxKind.PlusToken) return join([of(left), of(right)]);
        if (kind === ts.SyntaxKind.AmpersandAmpersandToken) {
            const possible = this.conditions.of({ kind: 'code', node: left, env }, true);
            return possible?.length === 0 ? of(right) : [{ text: possible ? HOLE : '', when: [] }];
        }
        const other =
            kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken;
        if (!other) return [{ text: HOLE, when: [] }];
        // A text that is written replaces one that is missing.
        const first = of(left).filter(({ text }) => text !== '');
        return first.length > 0 ? first : of(right);
    }
    children(nodes: readonly ts.JsxChild[], env: Env): readonly Wording[] {
        return join(nodes.map((node) => this.#child(node, env)));
    }
    #child(node: ts.JsxChild, env: Env): readonly Wording[] {
        if (ts.isJsxText(node)) return [{ text: jsxText(node), when: [] }];
        if (ts.isJsxExpression(node))
            return node.expression
                ? this.of({ kind: 'code', node: node.expression, env })
                : [{ text: '', when: [] }];
        const tag = ts.isJsxElement(node)
            ? node.openingElement.tagName.getText()
            : ts.isJsxSelfClosingElement(node)
              ? node.tagName.getText()
              : '';
        const block = /^[a-z]/u.test(tag) && !inline.test(tag);
        const found = this.element(node, env);
        // Text of blocks is read with a pause around it.
        return block ? found.map(({ text, when }) => ({ text: ' ' + text + ' ', when })) : found;
    }
    /** Tells equal ids apart, also when they are made at run time. */
    identity(value: Value): string {
        const found = this.resolver.resolve(value);
        const literal = literalOf(found);
        if (literal !== undefined) return literal;
        if (found.kind === 'open') return '$' + found.names.join('.');
        if (found.kind !== 'code') return '';
        const { node, env } = found;
        if (ts.isTemplateExpression(node)) {
            const parts = node.templateSpans.map(
                ({ expression, literal: { text } }) =>
                    this.identity({ kind: 'code', node: bare(expression), env }) + text
            );
            return node.head.text + parts.join('');
        }
        if (ts.isBinaryExpression(node))
            return [node.left, node.right]
                .map((side) => this.identity({ kind: 'code', node: side, env }))
                .join('');
        return ['#', node.getSourceFile().fileName, node.pos, env.id].join(':');
    }
}
