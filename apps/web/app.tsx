import type { ReactElement } from 'react';
import { ComparisonPage } from './comparison.js';
import { links, parseRoute, useHash, type Route } from './route.js';
import { RunPage } from './run.js';
import { RunsPage } from './runs.js';

function Page({ route }: { route: Route }): ReactElement {
    switch (route.page) {
        case 'runs': {
            return <RunsPage />;
        }
        case 'run': {
            return <RunPage key={route.runId} runId={route.runId} />;
        }
        case 'compare': {
            const { serviceId, head, base } = route;
            return <ComparisonPage serviceId={serviceId} head={head} base={base} />;
        }
    }
}
export function App(): ReactElement {
    const route = parseRoute(useHash());
    return (
        <>
            <header>
                <div>
                    <a className="brand" href={links.runs}>
                        Feature Map Agent
                    </a>
                    <span>이 컴퓨터에서만 열리는 관리 화면</span>
                </div>
            </header>
            <main>
                <Page route={route} />
            </main>
        </>
    );
}
