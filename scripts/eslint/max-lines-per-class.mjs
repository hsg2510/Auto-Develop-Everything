/** @param {ReadonlyArray<{ loc?: import('eslint').AST.SourceLocation | null | undefined }>} tokens */
function coveredLines(tokens) {
    const lines = new Set();
    for (const token of tokens) {
        if (!token.loc) continue;
        for (let line = token.loc.start.line; line <= token.loc.end.line; line++) {
            lines.add(line);
        }
    }
    return lines;
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'suggestion',
        docs: { description: 'Enforce a maximum number of lines per class' },
        schema: [
            {
                type: 'object',
                properties: {
                    max: { type: 'integer', minimum: 1 },
                    skipComments: { type: 'boolean' },
                    skipBlankLines: { type: 'boolean' },
                },
                additionalProperties: false,
            },
        ],
        messages: {
            exceed: 'Class {{name}} has too many lines ({{count}}). Maximum allowed is {{max}}.',
        },
    },
    create(context) {
        const { max = 500, skipComments = true, skipBlankLines = false } = context.options[0] ?? {};
        const source = context.sourceCode;
        const commentLines = coveredLines(source.getAllComments());
        const codeLines = coveredLines(source.ast.tokens);

        /** @param {Extract<import('eslint').Rule.Node, { type: 'ClassDeclaration' | 'ClassExpression' }>} node */
        function checkClass(node) {
            const { start, end } = source.getLoc(node);
            let count = 0;
            for (let line = start.line; line <= end.line; line++) {
                if (skipComments && commentLines.has(line) && !codeLines.has(line)) continue;
                if (skipBlankLines && !source.lines[line - 1]?.trim()) continue;
                count++;
            }
            if (count > max) {
                context.report({
                    node,
                    messageId: 'exceed',
                    data: { name: node.id?.name ?? '(anonymous)', count, max },
                });
            }
        }

        return { ClassDeclaration: checkClass, ClassExpression: checkClass };
    },
};
