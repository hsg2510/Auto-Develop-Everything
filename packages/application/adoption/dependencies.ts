import type {
    AdeArchivePort,
    OriginalsPort,
    OriginRecordPort,
    ProjectAppPort,
    ProjectSettingsPort,
    QaAgentWorkshop,
} from '@ade/ports';

export interface AdoptionDependencies {
    readonly archives: AdeArchivePort;
    readonly settings: ProjectSettingsPort;
    readonly originals: OriginalsPort;
    readonly records: OriginRecordPort;
    readonly apps: ProjectAppPort;
    readonly workshop: Pick<QaAgentWorkshop, 'enroll' | 'run'>;
}
