import { useEffect, useState } from 'react';

/** 화면이 열릴 때 한 번 불러온다. `key`가 바뀌면 다시 불러온다. */
export function useLoaded<T>(load: () => Promise<T>, key: string): T | undefined {
    const [loaded, setLoaded] = useState<{ readonly key: string; readonly data: T }>();
    useEffect(() => {
        let current = true;
        load()
            .then((data) => {
                if (current) setLoaded({ key, data });
            })
            .catch((error: unknown) => {
                console.warn(error);
            });
        return () => {
            current = false;
        };
        // `load`는 그릴 때마다 새로 만들어지므로 열쇠만 본다.
    }, [key]);
    return loaded?.key === key ? loaded.data : undefined;
}
