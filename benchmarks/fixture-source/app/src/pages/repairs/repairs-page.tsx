import { useState, type SyntheticEvent, type ReactNode } from 'react';
import { createRepair, fetchRepairs, type RepairDraft } from '../../api/workshop.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { FAILED, LIMITS } from '../../shared/limits.js';
import { REPAIR_KINDS } from '../../shared/options.js';
import { Button } from '../../ui/button.js';
import { CheckField, Field, SelectField, TextField } from '../../ui/field.js';
import { Panel } from '../../ui/panel.js';
import { RepairRow } from './repair-row.js';

const blank: RepairDraft = { item: '', kind: '', symptom: '', agreed: false };

function isComplete({ item, kind, agreed }: RepairDraft): boolean {
    return item.trim() !== '' && kind !== '' && agreed;
}

function PriceGuide(): ReactNode {
    const [open, setOpen] = useState(false);
    if (open) return <p>작은 가구는 오천 원, 조명은 삼천 원부터입니다.</p>;
    return (
        <Button
            onClick={() => {
                setOpen(true);
            }}
        >
            수리비 살펴보기
        </Button>
    );
}

export function RepairsPage(): ReactNode {
    const [draft, setDraft] = useState(blank);
    const [message, setMessage] = useState('');
    const repairs = useLoaded(fetchRepairs, 'repairs') ?? [];
    const update = (part: Partial<RepairDraft>) => {
        setDraft((current) => ({ ...current, ...part }));
    };

    async function send() {
        try {
            await createRepair(draft);
            setDraft(blank);
            setMessage('접수했습니다. 순서가 되면 알려 드립니다.');
        } catch {
            setMessage(FAILED);
        }
    }
    function handleSubmit(event: SyntheticEvent) {
        event.preventDefault();
        if (isComplete(draft)) void send();
    }

    return (
        <>
            <h1>고쳐 쓰기</h1>
            <form aria-label="수리 접수" onSubmit={handleSubmit}>
                <TextField
                    label="물건 이름"
                    value={draft.item}
                    maxLength={40}
                    required
                    onChange={(item) => {
                        update({ item });
                    }}
                />
                <SelectField
                    label="물건 종류"
                    value={draft.kind}
                    options={REPAIR_KINDS}
                    onChange={(kind) => {
                        update({ kind });
                    }}
                />
                <Field label="고장 난 곳">
                    <textarea
                        value={draft.symptom}
                        maxLength={LIMITS.symptom}
                        onChange={(event) => {
                            update({ symptom: event.target.value });
                        }}
                    />
                </Field>
                <CheckField
                    label="부품을 바꿔도 좋습니다"
                    checked={draft.agreed}
                    onChange={(agreed) => {
                        update({ agreed });
                    }}
                />
                <Button submit tone="main" disabled={!isComplete(draft)}>
                    수리 맡기기
                </Button>
                <p className="notice">{message}</p>
            </form>
            <PriceGuide />
            <Panel title="맡긴 물건">
                <table>
                    <tbody>
                        {repairs.map((repair) => (
                            <RepairRow key={repair.id} repair={repair} />
                        ))}
                    </tbody>
                </table>
            </Panel>
        </>
    );
}
