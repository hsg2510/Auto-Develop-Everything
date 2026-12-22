import { useState, type ReactNode } from 'react';
import { Button } from '../../ui/button.js';

const WAY = '느티나무 정류장에서 내려 골목으로 두 번째 집입니다.';

function useWay() {
    const [open, setOpen] = useState(false);
    const show = () => {
        setOpen(true);
    };
    return { open, show };
}

/** 넓은 화면에서 쓰는 안내. */
export function VisitCard(): ReactNode {
    const { open, show } = useWay();
    return (
        <div className="panel">
            <p>오전 열 시에 열고 저녁 아홉 시에 닫습니다.</p>
            <Button onClick={show}>오시는 길 보기</Button>
            {open && <p>{WAY}</p>}
        </div>
    );
}

/** 좁은 화면에서 쓰는 한 줄 안내. */
export function VisitBar(): ReactNode {
    const { open, show } = useWay();
    return (
        <div className="row">
            <span>10:00–21:00</span>
            <Button onClick={show}>오시는 길 보기</Button>
            {open && <span>{WAY}</span>}
        </div>
    );
}
