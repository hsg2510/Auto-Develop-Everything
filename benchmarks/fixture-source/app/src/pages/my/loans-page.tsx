import type { ReactNode } from 'react';
import { changeLoan, fetchLoans, type Loan } from '../../api/tools.js';
import { useAction } from '../../hooks/use-action.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { usePermission } from '../../session/session.js';
import { Button } from '../../ui/button.js';

function LoanRow({ loan, mayExtend }: { loan: Loan; mayExtend: boolean }): ReactNode {
    const book = useAction(() => changeLoan(loan.id, 'book'));
    const extend = useAction(() => changeLoan(loan.id, 'extend'));
    return (
        <tr>
            <th scope="row">{loan.tool}</th>
            <td>{loan.due}까지</td>
            <td>
                {!loan.booked && <Button onClick={book.run}>반납 시간 잡기</Button>}
                {mayExtend && <Button onClick={extend.run}>하루 더 쓰기</Button>}
            </td>
            <td>{book.message || extend.message}</td>
        </tr>
    );
}

export function LoansPage(): ReactNode {
    const loans = useLoaded(fetchLoans, 'loans');
    const mayExtend = usePermission('loans:extend');
    if (!loans) return <p>불러오는 중</p>;
    return (
        <table>
            <tbody>
                {loans.map((loan) => (
                    <LoanRow key={loan.id} loan={loan} mayExtend={mayExtend} />
                ))}
            </tbody>
        </table>
    );
}
