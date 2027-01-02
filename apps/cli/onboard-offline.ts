import fs from 'node:fs';
import {
    htmlRouteSchema,
    onboardingSchema,
    type OfflineScreen,
    type Spec,
    type TestCase,
} from '@ade/contracts';
import { existing, InitError } from './init-files.js';

export const declarationFile = '.ade/onboard.json';

export function safeRoute(route: string | null): string | null {
    if (route === null) return null;
    return /^\/(?!\/)[a-zA-Z0-9_/-]*$/u.test(route) || htmlRouteSchema.safeParse(route).success
        ? route
        : null;
}

function declarations(): readonly OfflineScreen[] {
    const raw = existing(declarationFile);
    if (raw === undefined) return [];
    try {
        return onboardingSchema.parse(JSON.parse(raw)).offlineScreens;
    } catch {
        throw new InitError(declarationFile + '의 version과 offlineScreens 경로를 확인하세요.');
    }
}

// Check the path without reading generated HTML or following links through a parent directory.
function present(file: string): boolean {
    let name = '';
    for (const part of file.split('/')) {
        name = name === '' ? part : name + '/' + part;
        const stat = fs.lstatSync(name, { throwIfNoEntry: false });
        if (!stat) return false;
        if (name === file) return stat.isFile() && stat.nlink === 1 && stat.size > 0;
        if (!stat.isDirectory()) return false;
    }
    return false;
}

function covered(screen: OfflineScreen, spec: Spec, tests: readonly TestCase[]): boolean {
    const ids = new Set(
        tests
            .filter((t) => t.file === screen.test && t.active && t.level === 'e2e')
            .flatMap((t) => t.ids)
    );
    const required = spec.criteria.filter((c) => c.check === 'e2e');
    return required.length > 0 && required.every((c) => ids.has(c.id));
}

export function offlineScreens(
    specs: readonly Spec[],
    tests: readonly TestCase[]
): readonly OfflineScreen[] {
    const entries = declarations();
    const seen = new Set<string>();
    for (const screen of entries) {
        const spec = specs.find(
            (s) => s.id === screen.id && s.status === 'ready' && s.route === screen.route
        );
        if (!spec || seen.has(screen.id))
            throw new InitError(
                declarationFile + '의 화면 ID와 명세 주소를 확인하세요: ' + screen.id
            );
        if (!present(screen.document))
            throw new InitError('오프라인 HTML을 확인하세요: ' + screen.document);
        if (!present(screen.test) || !covered(screen, spec, tests))
            throw new InitError('오프라인 화면의 활성 E2E 조건을 확인하세요: ' + screen.test);
        seen.add(screen.id);
    }
    return entries;
}
