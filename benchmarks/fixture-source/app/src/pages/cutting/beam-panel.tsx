import { useState, type ReactNode } from 'react';
import { Button } from '../../ui/button.js';
import { CheckField, Field } from '../../ui/field.js';
import { Panel } from '../../ui/panel.js';

const WON_PER_CM = 45;

export function BeamPanel(): ReactNode {
    const [length, setLength] = useState('');
    const [dried, setDried] = useState(false);
    const [quote, setQuote] = useState('');
    const clear = () => {
        setLength('');
        setQuote('');
    };
    const estimate = () => {
        const won = Number(length) * WON_PER_CM;
        setQuote(`예상 비용 ${won.toLocaleString('ko')}원`);
    };
    return (
        <Panel title="각재">
            <Field label="각재 길이">
                <input
                    type="number"
                    min={20}
                    max={360}
                    value={length}
                    onChange={(event) => {
                        setLength(event.target.value);
                    }}
                />
            </Field>
            <CheckField label="말린 나무로" checked={dried} onChange={setDried} />
            <div className="row">
                <Button onClick={clear}>치수 지우기</Button>
                <Button disabled={length === '' || !dried} onClick={estimate}>
                    각재 견적 보기
                </Button>
            </div>
            <p className="notice">{quote}</p>
        </Panel>
    );
}
