import { addDays } from './domain/calendar.mjs';
import { SHOP } from './domain/repairs.mjs';

/** 한곳에서 생긴 일을 다른 기능에 이어 준다. */
export function connect({ events, person, calendar, loans, benches, repairs }) {
    const tell = (id, text) => person(id).messages.unshift(text);

    events.on('loan.closed', ({ who, late }) => {
        if (late > 0) person(who).restUntil = addDays(calendar.today, late);
    });
    events.on('tool.damaged', ({ tool }) => {
        tool.repairing = true;
        repairs.receiveTool(tool);
    });
    events.on('repair.done', ({ repair }) => {
        if (repair.who !== SHOP) {
            tell(repair.who, `‘${repair.name}’ 수리가 끝났습니다. 카운터에서 찾아가세요.`);
            return;
        }
        const tool = loans.tool(repair.tool);
        tool.repairing = false;
        loans.release(tool);
    });
    events.on('class.attended', ({ who, lesson }) => {
        if (lesson.safety) person(who).trained = true;
    });
    events.on('class.seated', ({ who, lesson }) => {
        tell(who, `빈자리가 나서 ‘${lesson.title}’ 강습에 들어갔습니다.`);
    });
    events.on('day.closed', ({ day }) => {
        loans.moveDue(day);
        for (const booking of benches.clear(day)) {
            tell(booking.who, `쉬는 날이 되어 ${benches.label(booking)} 예약을 거두었습니다.`);
        }
    });
}
