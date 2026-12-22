import { useState, type ReactNode } from 'react';
import { quoteBoard } from '../../api/workshop.js';
import { useAction } from '../../hooks/use-action.js';
import { LIMITS } from '../../shared/limits.js';
import { THICKNESSES, WOODS } from '../../shared/options.js';
import { Button } from '../../ui/button.js';
import { Field, SelectField } from '../../ui/field.js';
import { Panel } from '../../ui/panel.js';

const EDGE_WOOD = 'oak';
const EDGE_THICKNESS = '30';

export function BoardPanel(): ReactNode {
    const [wood, setWood] = useState('');
    const [thickness, setThickness] = useState('');
    const [width, setWidth] = useState('');
    const [edge, setEdge] = useState(false);
    const quote = useAction(() => quoteBoard(wood, Number(width)));
    // 모서리를 둥글리는 날은 두꺼운 참나무에만 맞는다.
    const edgeFits = wood === EDGE_WOOD && thickness === EDGE_THICKNESS;
    const measured = Boolean(wood) && Boolean(width);

    return (
        <Panel title="판재">
            <SelectField label="나무" value={wood} options={WOODS} onChange={setWood} />
            <SelectField
                label="두께"
                value={thickness}
                options={THICKNESSES}
                onChange={setThickness}
            />
            <Field label="판재 너비">
                <input
                    type="number"
                    min={LIMITS.boardMin}
                    max={LIMITS.boardMax}
                    value={width}
                    onChange={(event) => {
                        setWidth(event.target.value);
                    }}
                />
            </Field>
            <div className="row">
                <Button
                    onClick={() => {
                        setWidth('');
                    }}
                >
                    치수 지우기
                </Button>
                <Button disabled={!measured || quote.busy} onClick={quote.run}>
                    판재 견적 보기
                </Button>
                <Button
                    disabled={!edgeFits}
                    onClick={() => {
                        setEdge(true);
                    }}
                >
                    모서리 가공 보기
                </Button>
            </div>
            <p className="notice">{quote.message}</p>
            {edge && <p>둥근 모서리는 한 변에 이천 원입니다.</p>}
        </Panel>
    );
}
