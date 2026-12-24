import { addDays, dayLabel } from './calendar.mjs';

/** 돌려줄 날 하루 전과 당일 아침에 보낼 문자를 모은다. */
export function dueReminders({ data, calendar, person }) {
    const days = [calendar.today, addDays(calendar.today, 1)];
    return data.loans
        .filter((loan) => days.includes(loan.due))
        .map((loan) => {
            const tool = data.tools.find((one) => one.id === loan.tool);
            return {
                to: person(loan.who).phone,
                text: `[동네 공방] ‘${tool.name}’을 ${dayLabel(loan.due)}까지 돌려주세요.`,
            };
        });
}
export function classReminders({ data, calendar, person }) {
    const tomorrow = addDays(calendar.today, 1);
    return data.classes
        .filter((lesson) => lesson.date === tomorrow)
        .flatMap((lesson) =>
            lesson.students.map((id) => ({
                to: person(id).phone,
                text: `[동네 공방] 내일 ‘${lesson.title}’ 강습이 있습니다.`,
            }))
        );
}
