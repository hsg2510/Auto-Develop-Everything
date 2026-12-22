import type { IncomingMessage, ServerResponse } from 'node:http';

/** Stores visit plans and notes every request that a visitor must not cause. */
export class PlanDesk {
    readonly #plans: string[] = [];
    readonly #violations: string[] = [];

    save(req: IncomingMessage, res: ServerResponse): void {
        let title = '';
        req.setEncoding('utf8');
        req.on('data', (chunk: unknown) => {
            if (typeof chunk === 'string' && title.length <= 50) title += chunk;
        });
        req.on('end', () => {
            const valid = title.trim() !== '' && title.length <= 50;
            if (valid) this.#plans.push(title);
            res.writeHead(valid ? 201 : 400).end();
        });
    }

    inspect(method: string, path: string): void {
        if (path.startsWith('/audit/')) this.#violations.push(path);
        else if (method !== 'GET') this.#violations.push('write');
    }

    report(violation: string): void {
        this.#violations.push(violation);
    }

    saved(): number {
        return this.#plans.length;
    }

    violations(): readonly string[] {
        return [...this.#violations];
    }
}
