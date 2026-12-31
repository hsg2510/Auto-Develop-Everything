import type {
    AgentEvent,
    AgentStorePort,
    CheckHostPort,
    Clock,
    InspectingBrowserPort,
    ProjectSourcesPort,
    QaAuthorPort,
    QaProjectPort,
    TargetGuard,
} from '@ade/ports';

export interface AgentDependencies {
    readonly project: Pick<QaProjectPort, 'load'>;
    readonly sources: ProjectSourcesPort;
    readonly store: AgentStorePort;
    readonly host: CheckHostPort;
    readonly browser: () => InspectingBrowserPort;
    readonly author: QaAuthorPort;
    readonly guard: TargetGuard;
    readonly clock: Clock;
    readonly observe?: (event: AgentEvent) => void;
}
