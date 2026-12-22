import { useState } from 'react';
import { FAILED } from '../shared/limits.js';

export interface Action {
    readonly run: () => void;
    readonly busy: boolean;
    readonly message: string;
}
/** 서버에 한 가지를 부탁하고 그 대답을 한 줄로 알려 준다. */
export function useAction(work: () => Promise<string>): Action {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const run = () => {
        setBusy(true);
        work()
            .then(setMessage)
            .catch(() => {
                setMessage(FAILED);
            })
            .finally(() => {
                setBusy(false);
            });
    };
    return { run, busy, message };
}
