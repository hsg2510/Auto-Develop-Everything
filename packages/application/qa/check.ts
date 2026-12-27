import type { QaGate } from '@ade/contracts';
import type { CheckQa, QaProjectPort, QaProjectState } from '@ade/ports';
import { evaluateGate } from '@ade/quality';

export class CheckQaHandler implements CheckQa {
    constructor(private readonly project: QaProjectPort) {}
    async execute(project: string): Promise<QaGate> {
        return evaluateGate(await this.project.load(project));
    }
}

export async function checkedMap(
    project: QaProjectPort,
    root: string
): Promise<Pick<QaProjectState, 'specs' | 'tests'>> {
    const state = await project.load(root);
    if (!evaluateGate(state).ready) throw new Error('Map QA incomplete');
    const specs = state.specs.filter((item) => item.status === 'ready');
    if (specs.length === 0) throw new Error('Map empty');
    return {
        specs,
        tests: state.tests.filter((test) => test.active),
    };
}
