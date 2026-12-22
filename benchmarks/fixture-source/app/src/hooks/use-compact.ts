import { useEffect, useState } from 'react';

const query = '(max-width: 600px)';

/** 좁은 화면인지. 창 크기가 바뀌면 따라간다. */
export function useCompact(): boolean {
    const [compact, setCompact] = useState(() => globalThis.matchMedia(query).matches);
    useEffect(() => {
        const list = globalThis.matchMedia(query);
        const update = () => {
            setCompact(list.matches);
        };
        list.addEventListener('change', update);
        return () => {
            list.removeEventListener('change', update);
        };
    }, []);
    return compact;
}
