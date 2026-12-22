import { useState, type ReactNode } from 'react';
import { Can } from '../../access/can.js';
import { fetchChecks, fetchTool, joinWaitlist, type Tool } from '../../api/tools.js';
import { useAction } from '../../hooks/use-action.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { Link, useParams } from '../../router/index.js';
import { STAFF_ROLES } from '../../session/roles.js';
import { Button } from '../../ui/button.js';
import { Panel } from '../../ui/panel.js';
import { Tabs } from '../../ui/tabs.js';
import { LoanBox } from './loan-box.js';

const TABS = [
    { id: 'about', label: '설명' },
    { id: 'history', label: '지난 대여' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function History(): ReactNode {
    const [all, setAll] = useState(false);
    return (
        <div>
            <p>이번 달에 세 번 나갔습니다.</p>
            <Button
                onClick={() => {
                    setAll(true);
                }}
            >
                더 오래된 기록 보기
            </Button>
            {all && <p>지난해에는 스물두 번 나갔습니다.</p>}
        </div>
    );
}

function WaitBox({ tool }: { readonly tool: Tool }): ReactNode {
    const wait = useAction(() => joinWaitlist(tool.id));
    return (
        <Panel title="기다리기">
            <Button disabled={wait.busy} onClick={wait.run}>
                돌아오면 알림 받기
            </Button>
            <p className="notice">{wait.message}</p>
        </Panel>
    );
}

function CheckNotes({ toolId }: { readonly toolId: number }): ReactNode {
    const checks = useAction(() => fetchChecks(toolId));
    return (
        <p>
            <Button onClick={checks.run}>점검 기록 보기</Button> <span>{checks.message}</span>
        </p>
    );
}

export function ToolPage(): ReactNode {
    const { toolId = '' } = useParams();
    const tool = useLoaded(() => fetchTool(toolId), toolId);
    const [tab, setTab] = useState<TabId>('about');
    if (!tool) return <p>불러오는 중</p>;
    return (
        <>
            <h1>{tool.name}</h1>
            <Tabs items={TABS} current={tab} onChange={setTab} />
            {tab === 'about' && <p>{tool.about}</p>}
            {tab === 'history' && <History />}
            {tool.available ? <LoanBox tool={tool} /> : <WaitBox tool={tool} />}
            <Can anyOf={STAFF_ROLES}>
                <CheckNotes toolId={tool.id} />
            </Can>
            <Link to="/tools">공구 목록으로</Link>
        </>
    );
}
