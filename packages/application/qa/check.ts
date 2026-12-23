import type { QaGate } from '@ade/contracts';
import type { CheckQa, QaProjectPort } from '@ade/ports';
import { evaluateGate } from '@ade/quality';

export class CheckQaHandler implements CheckQa {
    constructor(private readonly project: QaProjectPort) {}
    async execute(project: string): Promise<QaGate> {
        return evaluateGate(await this.project.load(project));
    }
}
