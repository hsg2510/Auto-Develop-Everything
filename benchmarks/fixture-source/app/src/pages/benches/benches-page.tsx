import { useState, type ReactNode } from 'react';
import { callHelper, findSeats } from '../../api/workshop.js';
import { Link } from '../../router/index.js';
import { FAILED } from '../../shared/limits.js';
import { BENCHES, SLOTS } from '../../shared/options.js';
import { Button } from '../../ui/button.js';
import { Dialog } from '../../ui/dialog.js';
import { Field, SelectField } from '../../ui/field.js';

interface Booking {
    readonly bench: string;
    readonly slot: string;
    readonly people: string;
}

const empty: Booking = { bench: '', slot: '', people: '' };

export function BenchesPage(): ReactNode {
    const [booking, setBooking] = useState(empty);
    const [rulesOpen, setRulesOpen] = useState(false);
    const [answer, setAnswer] = useState('');

    const chosen = booking.bench !== '' && booking.slot !== '';
    // 용접은 도우미가 나오는 시간에만 할 수 있다.
    const welding = booking.bench === 'metal' && booking.slot === 'morning';

    const tell = async (question: Promise<string>) => {
        setAnswer(await question.catch(() => FAILED));
    };
    const handleCheck = () => {
        void tell(findSeats(booking.bench, booking.slot));
    };
    const handleHelper = () => {
        void tell(callHelper(booking.slot));
    };

    return (
        <>
            <h1>작업대</h1>
            <SelectField
                label="작업대 종류"
                value={booking.bench}
                options={BENCHES}
                onChange={(bench) => {
                    setBooking({ ...booking, bench });
                }}
            />
            <SelectField
                label="시간대"
                value={booking.slot}
                options={SLOTS}
                onChange={(slot) => {
                    setBooking({ ...booking, slot });
                }}
            />
            <Field label="함께 쓰는 사람">
                <input
                    type="number"
                    min={1}
                    max={6}
                    value={booking.people}
                    onChange={(event) => {
                        setBooking({ ...booking, people: event.target.value });
                    }}
                />
            </Field>
            <p className="row">
                <Button tone="main" disabled={!chosen} onClick={handleCheck}>
                    남은 자리 보기
                </Button>
                {welding && <Button onClick={handleHelper}>용접 도우미 부르기</Button>}
                <Button
                    onClick={() => {
                        setRulesOpen(true);
                    }}
                >
                    이용 규칙 보기
                </Button>
            </p>
            <p className="notice">{answer}</p>
            {rulesOpen && (
                <Dialog
                    title="작업대 이용 규칙"
                    onClose={() => {
                        setRulesOpen(false);
                    }}
                >
                    <p>쓰고 나면 톱밥을 치우고 공구를 제자리에 둡니다.</p>
                    <Link to="/classes">안전 강습 찾기</Link>
                </Dialog>
            )}
        </>
    );
}
