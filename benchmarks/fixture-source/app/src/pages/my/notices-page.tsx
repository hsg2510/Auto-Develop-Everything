import { useState, type ReactNode } from 'react';
import { fetchNotices, saveNotices, type NoticeSettings } from '../../api/workshop.js';
import { useAction } from '../../hooks/use-action.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { NOTICE_WAYS } from '../../shared/options.js';
import { Button } from '../../ui/button.js';
import { CheckField, SelectField } from '../../ui/field.js';

export function NoticesPage(): ReactNode {
    const saved = useLoaded(fetchNotices, 'notices');
    if (!saved) return <p>불러오는 중</p>;
    return <NoticeForm saved={saved} />;
}

function NoticeForm({ saved }: { readonly saved: NoticeSettings }): ReactNode {
    const [settings, setSettings] = useState(saved);
    const [sample, setSample] = useState(false);
    const saving = useAction(() => saveNotices(settings));
    const change = (part: Partial<NoticeSettings>) => {
        setSettings({ ...settings, ...part });
    };
    return (
        <>
            <CheckField
                label="돌려줄 날 하루 전에 알림"
                checked={settings.beforeDue}
                onChange={(beforeDue) => {
                    change({ beforeDue });
                }}
            />
            <CheckField
                label="강습 소식도 받기"
                checked={settings.courseNews}
                onChange={(courseNews) => {
                    change({ courseNews });
                }}
            />
            <SelectField
                label="받는 방법"
                value={settings.way}
                options={NOTICE_WAYS}
                onChange={(way) => {
                    change({ way });
                }}
            />
            <p className="row">
                <Button
                    disabled={!settings.courseNews}
                    onClick={() => {
                        setSample(true);
                    }}
                >
                    소식 견본 보기
                </Button>
                <Button tone="main" disabled={saving.busy} onClick={saving.run}>
                    알림 저장
                </Button>
            </p>
            {sample && <p>다음 달 의자 만들기 강습이 열립니다.</p>}
            <p className="notice">{saving.message}</p>
        </>
    );
}
