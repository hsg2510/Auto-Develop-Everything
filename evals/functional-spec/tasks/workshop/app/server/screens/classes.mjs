import { may } from '../access.mjs';
import { BENCHES } from '../domain/benches.mjs';
import { dayLabel } from '../domain/calendar.mjs';
import { button, table } from '../html.mjs';

const SLOT_NAME = { morning: '오전', afternoon: '오후', evening: '저녁' };

function listPage({ classes }, query) {
    const [past, open] = [query.get('past'), query.get('open')];
    const rows = classes
        .list({ past, open })
        .map((one) => [
            `<a href="/classes/${one.id}">${one.title}</a>`,
            `${dayLabel(one.date)} ${SLOT_NAME[one.slot]}`,
            classes.left(one) > 0 ? `${classes.left(one)}자리` : '자리가 다 찼습니다',
        ]);
    return {
        title: '강습',
        body: `<h1>${past === '1' ? '지난 강습' : '강습'}</h1>
<nav aria-label="강습 거르기"><a href="/classes">앞으로 할 강습</a> <a href="/classes?open=1">자리가 남은 강습</a> <a href="/classes?past=1">지난 강습</a></nav>
${table('강습', ['이름', '날짜', '남은 자리'], rows, '강습이 없습니다.')}`,
    };
}
function joinPart({ classes, flags }, user, lesson) {
    if (classes.passed(lesson)) return '<p>끝난 강습입니다.</p>';
    if (lesson.students.includes(user.id)) {
        return '<p>신청한 강습입니다. <a href="/my">내 공방</a>에서 거둡니다.</p>';
    }
    if (classes.left(lesson) > 0) {
        return `<button type="button" id="join" data-url="/classes/${lesson.id}/join">신청하기</button>`;
    }
    const waiting = lesson.waiting.includes(user.id)
        ? '<p>빈자리를 기다리는 중입니다.</p>'
        : button(`/classes/${lesson.id}/queue`, '빈자리 기다리기');
    return `<p>자리가 다 찼습니다.</p>${flags.waitlist ? waiting : ''}`;
}
function rollPart({ calendar, person }, user, lesson) {
    if (!may(user, 'attendance')) return '';
    const rows = lesson.students.map((id) => {
        const came = lesson.came.includes(id);
        const change = button(`/classes/${lesson.id}/attend`, came ? '출석 지우기' : '출석', {
            who: id,
            came: came ? '' : 'on',
        });
        return [
            person(id).name,
            came ? '왔음' : '',
            lesson.date > calendar.today ? '강습하는 날부터 적습니다' : change,
        ];
    });
    return `<h2>신청한 사람</h2>${table('명단', ['이름', '출석', '바꾸기'], rows, '아직 없습니다.')}`;
}
function lessonPage(shop, user, lesson) {
    const { classes } = shop;
    return {
        title: lesson.title,
        scripts: ['class'],
        body: `<h1>${lesson.title}</h1><p>${lesson.about}</p><dl><dt>날짜</dt><dd>${dayLabel(lesson.date)} ${SLOT_NAME[lesson.slot]}</dd>
<dt>자리</dt><dd>${lesson.seats}자리 가운데 ${Math.max(0, classes.left(lesson))}자리 남음</dd>
<dt>쓰는 곳</dt><dd>${BENCHES[lesson.bench]?.name ?? '강의실'}</dd></dl>
${lesson.needsTraining ? '<p>안전 교육을 마친 사람만 듣습니다.</p>' : ''}
<div id="join-part">${joinPart(shop, user, lesson)}</div><p id="answer" role="status"></p>${rollPart(shop, user, lesson)}`,
    };
}
export function classRoutes(shop) {
    const { classes } = shop;
    return [
        ['GET', '/classes', ({ query }) => listPage(shop, query)],
        [
            'GET',
            '/classes/:id',
            ({ user, params }) => lessonPage(shop, user, classes.find(params.id)),
        ],
        [
            'POST',
            '/classes/:id/join',
            ({ user, params }) => {
                classes.join(user, classes.find(params.id));
                return { json: { message: '신청했습니다. ‘내 공방’에서 볼 수 있습니다.' } };
            },
        ],
        [
            'POST',
            '/classes/:id/queue',
            ({ user, params, say, go }) => {
                classes.queue(user, classes.find(params.id));
                say('빈자리가 나면 알려 드립니다.');
                go(`/classes/${params.id}`);
            },
        ],
        [
            'POST',
            '/classes/:id/cancel',
            ({ user, params, say, go }) => {
                classes.cancel(user, classes.find(params.id));
                say('강습 신청을 거두었습니다.');
                go('/my');
            },
        ],
        [
            'POST',
            '/classes/:id/attend',
            ({ params, form, go }) => {
                classes.attend(classes.find(params.id), form.who, form.came === 'on');
                go(`/classes/${params.id}`);
            },
            'attendance',
        ],
    ];
}
