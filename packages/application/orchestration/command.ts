import type { ActionSpec, Attempt, UIState } from '@ade/contracts';
import type { ActionPort, DispatchResult, Permit, Clock } from '@ade/ports';
import type { ExecutionPolicy } from '@ade/exploration';

export interface ExplorationCommand {
    execute(port: ActionPort, permit: Permit): Promise<DispatchResult>;
}
class ControlCommand implements ExplorationCommand {
    constructor(
        private readonly action: ActionSpec,
        private readonly withoutWrite = false
    ) {}
    execute(port: ActionPort, permit: Permit): Promise<DispatchResult> {
        const limits = this.withoutWrite ? ({ withoutWrite: true } as const) : {};
        return port.dispatch(this.action, { ...permit, ...limits });
    }
}
class OpenSeedCommand implements ExplorationCommand {
    constructor(private readonly open: () => Promise<void>) {}
    async execute(): Promise<DispatchResult> {
        await this.open();
        return { status: 'sent' };
    }
}
export class CommandExecutor {
    readonly #used = new Set<string>();
    constructor(
        private readonly port: ActionPort,
        private readonly clock: Clock,
        private readonly policy: Pick<ExecutionPolicy, 'evaluate'>
    ) {}
    dispatchOnce(attempt: Attempt, state: UIState, action: ActionSpec): Promise<DispatchResult> {
        const decision = this.policy.evaluate(action, state.observation);
        if (
            decision.kind !== 'Allow' ||
            attempt.actionId !== action.id ||
            attempt.effect !== decision.effect ||
            attempt.from !== state.id
        )
            return Promise.resolve({ status: 'rejected', reason: 'scope-changed' });
        const { withoutWrite } = decision;
        const command = new ControlCommand(action, withoutWrite);
        return this.issue(attempt, command, state.observation.revision);
    }
    open(attempt: Attempt, open: () => Promise<void>): Promise<DispatchResult> {
        if (!['seed', 'restore', 'reconcile'].includes(attempt.kind))
            throw new Error('expected navigation');
        return this.issue(attempt, new OpenSeedCommand(open), 'seed');
    }
    private async issue(
        attempt: Attempt,
        command: ExplorationCommand,
        revision: string
    ): Promise<DispatchResult> {
        const expiresAt = attempt.startedAt + 10_000;
        if (
            attempt.status !== 'Dispatching' ||
            this.#used.has(attempt.id) ||
            expiresAt <= this.clock.now()
        )
            return { status: 'rejected', reason: 'invalid-permit' };
        this.#used.add(attempt.id);
        try {
            return await command.execute(this.port, {
                revision,
                expiresAt,
                attemptId: attempt.id,
                candidateId: attempt.actionId,
                effect: attempt.effect,
                ...(attempt.input === undefined ? {} : { input: attempt.input }),
            });
        } catch (error) {
            // The stored session is gone, so the browser never contacted the service.
            if (error instanceof Error && error.message === 'session-unavailable')
                return { status: 'rejected', reason: error.message };
            return { status: 'unknown', reason: 'dispatch-error' };
        }
    }
}
