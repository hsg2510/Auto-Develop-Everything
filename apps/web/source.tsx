import { useMemo, useState, type ReactElement } from 'react';
import type { ReportView, SourceView } from '@ade/contracts';
import { SourceDigest, type DigestItem } from '@ade/reporting';
import { Choices, Item, Lines } from './pieces.js';
import { count, labels } from './wording.js';

const MOST = 80;
function Finding({ item }: { item: DigestItem }): ReactElement {
    const chips = item.badges.map(([text, tone]) => [text, tone === '' ? 'plain' : tone] as const);
    return (
        <Item title={item.title} chips={chips}>
            <dl>
                {item.lines.map(([name, values]) => (
                    <Lines key={name} name={name} items={values} />
                ))}
            </dl>
        </Item>
    );
}
/** The code of the project next to what the browser saw. */
export function SourceTab({
    source,
    view,
}: {
    source: SourceView;
    view: ReportView;
}): ReactElement {
    const digest = useMemo(() => new SourceDigest(source, view, labels), [source, view]);
    const sections = useMemo(() => digest.sections(), [digest]);
    const [chosen, setChosen] = useState('links');
    const section = sections.find(({ key }) => key === chosen);
    const choices = sections.map(({ key, title, items }) => ({
        value: key,
        text: title,
        count: items.length,
    }));
    return (
        <>
            <dl>
                {digest.project().map(([name, values]) => (
                    <Lines key={name} name={name} items={values} />
                ))}
            </dl>
            <div className="bar">
                <Choices label="소스" value={chosen} onChange={setChosen} items={choices} />
            </div>
            {section && (
                <>
                    <p>{section.about}</p>
                    {section.items.length === 0 && <p className="empty">{section.empty}</p>}
                    {section.items.slice(0, MOST).map((item) => (
                        <Finding key={item.id} item={item} />
                    ))}
                    {section.items.length > MOST && (
                        <p>
                            전체 {count(section.items.length)}개 중 {count(MOST)}개입니다. 나머지는
                            보고서에 있습니다.
                        </p>
                    )}
                </>
            )}
        </>
    );
}
