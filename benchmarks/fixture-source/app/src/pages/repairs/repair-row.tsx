import type { ReactNode } from 'react';
import { cancelRepair, type Repair } from '../../api/workshop.js';
import { useAction } from '../../hooks/use-action.js';
import { Button } from '../../ui/button.js';

const STATUS: Readonly<Record<Repair['status'], string>> = {
    waiting: '차례를 기다립니다',
    working: '고치고 있습니다',
    done: '다 고쳤습니다',
};

export function RepairRow({ repair }: { readonly repair: Repair }): ReactNode {
    const cancel = useAction(() => cancelRepair(repair.id));
    const waiting = repair.status === 'waiting';
    return (
        <tr>
            <th scope="row">{repair.item}</th>
            <td>{cancel.message || STATUS[repair.status]}</td>
            <td>{waiting && <Button onClick={cancel.run}>접수 거두기</Button>}</td>
        </tr>
    );
}
