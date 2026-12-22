import { useState, type ReactNode } from 'react';
import { Can } from '../../access/can.js';
import { addStock, discardStock, fetchStock } from '../../api/staff.js';
import { useAction } from '../../hooks/use-action.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { LIMITS } from '../../shared/limits.js';
import { Button } from '../../ui/button.js';
import { Field, TextField } from '../../ui/field.js';

function DiscardButton({ itemId }: { readonly itemId: number }): ReactNode {
    const discard = useAction(() => discardStock(itemId));
    return <Button onClick={discard.run}>폐기 처리</Button>;
}

export function StockPage(): ReactNode {
    const stock = useLoaded(fetchStock, 'stock') ?? [];
    const [name, setName] = useState('');
    const [amount, setAmount] = useState('1');
    const adding = useAction(() => addStock(name, Number(amount)));
    return (
        <>
            <h1>재고 관리</h1>
            <TextField
                label="품목 이름"
                value={name}
                maxLength={LIMITS.stockName}
                onChange={setName}
            />
            <Field label="들어온 수량">
                <input
                    type="number"
                    min={1}
                    max={500}
                    value={amount}
                    onChange={(event) => {
                        setAmount(event.target.value);
                    }}
                />
            </Field>
            <Button tone="main" onClick={adding.run}>
                창고에 등록
            </Button>
            <p className="notice">{adding.message}</p>
            <ul className="cards">
                {stock.map((item) => (
                    <li key={item.id}>
                        {item.name} {item.amount}개{' '}
                        <Can permission="stock:discard">
                            <DiscardButton itemId={item.id} />
                        </Can>
                    </li>
                ))}
            </ul>
        </>
    );
}
