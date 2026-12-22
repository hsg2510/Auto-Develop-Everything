import { useState, type ReactNode } from 'react';
import { requestLoan, type Tool } from '../../api/tools.js';
import { useAction } from '../../hooks/use-action.js';
import { LOAN_PERIODS } from '../../shared/options.js';
import { Button } from '../../ui/button.js';
import { CheckField, SelectField } from '../../ui/field.js';
import { Panel } from '../../ui/panel.js';

export function LoanBox({ tool }: { readonly tool: Tool }): ReactNode {
    const [period, setPeriod] = useState('');
    const [understood, setUnderstood] = useState(false);
    const lending = useAction(() => requestLoan(tool.id, Number(period)));
    const ready = period !== '' && understood;

    return (
        <Panel title="대여">
            <SelectField
                label="대여 기간"
                value={period}
                options={LOAN_PERIODS}
                onChange={setPeriod}
            />
            <CheckField
                label="보증 안내를 읽었습니다"
                checked={understood}
                onChange={setUnderstood}
            />
            <Button tone="main" disabled={!ready || lending.busy} onClick={lending.run}>
                빌리기
            </Button>
            <p className="notice">{lending.message}</p>
        </Panel>
    );
}
