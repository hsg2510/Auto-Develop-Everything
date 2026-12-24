// QA 집계를 합쳐 조건별 순위와 기준선과의 차이를 낸다.
// node rank.mjs <집계.json...>
// 심은 버그(planted)와 원래 있던 버그(old)를 따로 세고 합(found)도 낸다. 원래 버그는 명세서의 ‘확인이 필요한 것’을 따라가면 찾기 쉽다.
import { readFileSync } from 'node:fs';

const rounds = process.argv.slice(2).map((file) => JSON.parse(readFileSync(file, 'utf8')));
const rows = rounds.flat();
const conditions = [...new Set(rows.map((row) => row.condition))].toSorted();
const tasks = [...new Set(rows.map((row) => row.task))].toSorted();
const sum = (list, field) => list.reduce((total, row) => total + row[field], 0);
const mean = (list) => list.reduce((total, value) => total + value, 0) / list.length;
const of = (condition, task) =>
    rows.filter((row) => row.condition === condition && (!task || row.task === task));
const score = (field) => (condition, task) =>
    field === 'found'
        ? sum(of(condition, task), 'planted') + sum(of(condition, task), 'old')
        : sum(of(condition, task), field);

console.log(
    '조건'.padEnd(16),
    '심은 버그',
    '원래 버그',
    '합',
    '그 밖의 진짜',
    '오탐',
    '(명세 탓)',
    '| 과제별 합',
    tasks.join(' ')
);
for (const condition of conditions) {
    const own = of(condition);
    const byTask = tasks.map(
        (task) => `${score('planted')(condition, task)}+${score('old')(condition, task)}`
    );
    console.log(
        condition.padEnd(16),
        sum(own, 'planted'),
        sum(own, 'old'),
        score('found')(condition),
        sum(own, 'real'),
        sum(own, 'wrong'),
        `(${sum(own, 'bySpec')})`,
        '|',
        byTask.join(' ')
    );
}

/** 과제마다 같은 점수는 평균 순위를 준다. */
function ranks(field, group) {
    const total = Object.fromEntries(group.map((condition) => [condition, []]));
    for (const task of tasks) {
        const values = group.map((condition) => score(field)(condition, task));
        group.forEach((condition, at) => {
            const above = values.filter((value) => value > values[at]).length;
            const same = values.filter((value) => value === values[at]).length;
            total[condition].push(above + (same + 1) / 2);
        });
    }
    return Object.fromEntries(
        Object.entries(total).map(([condition, list]) => [condition, mean(list)])
    );
}

/** 과제와 회차마다 조건 이름을 바꾸어도 이만한 차이가 나는 비율 */
function signFlip(field, one, other) {
    const at = rounds.flatMap((round) =>
        tasks.map((task) => {
            const value = (condition) => {
                const row = round.find(
                    (each) => each.condition === condition && each.task === task
                );
                return field === 'found' ? row.planted + row.old : row[field];
            };
            return value(one) - value(other);
        })
    );
    const seen = Math.abs(at.reduce((a, b) => a + b, 0));
    let as = 0;
    for (let bits = 0; bits < 2 ** at.length; bits += 1)
        if (
            Math.abs(
                at.reduce(
                    (total, value, index) => total + (bits & (1 << index) ? -value : value),
                    0
                )
            ) >= seen
        )
            as += 1;
    return { diff: at.reduce((a, b) => a + b, 0), p: as / 2 ** at.length };
}

const written = conditions.filter((condition) => condition !== 'none');
for (const field of ['planted', 'old', 'found']) {
    const average = ranks(field, written);
    console.log(`\n[${field}] 평균 순위(낮을수록 좋다), 기준선과의 차이, p`);
    for (const condition of written.toSorted((a, b) => average[a] - average[b])) {
        const { diff, p } = signFlip(field, condition, 'baseline');
        console.log(
            condition.padEnd(16),
            average[condition].toFixed(2),
            diff > 0 ? `+${diff}` : diff,
            `p=${p.toFixed(2)}`
        );
    }
    const tops = tasks.map((left) => {
        const total = written.map((condition) => [
            condition,
            tasks
                .filter((task) => task !== left)
                .reduce((all, task) => all + score(field)(condition, task), 0),
        ]);
        const best = Math.max(...total.map(([, value]) => value));
        return `${left} 빼면 ${total
            .filter(([, value]) => value === best)
            .map(([name]) => name)
            .join('=')}`;
    });
    console.log('과제 하나를 뺀 1위:', tops.join(', '));
}
console.log('\n기준선 대 문서 없음', JSON.stringify(signFlip('found', 'baseline', 'none')));
