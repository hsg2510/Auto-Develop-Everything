import { options } from '../html.mjs';
import { Refusal } from '../web.mjs';

const STARTS = [
    ['/', '첫 화면'],
    ['/tools', '공구'],
    ['/my', '내 공방'],
];

function settingsPage(user) {
    return {
        title: '설정',
        scripts: ['settings'],
        body: `<h1>설정</h1><form method="post" action="/settings" id="settings">
<p><label>들어오면 먼저 볼 화면 <select name="start">${options(STARTS, user.start)}</select></label></p>
<p><label><input type="checkbox" name="news"${user.news ? ' checked' : ''}> 강습 소식도 받기</label> <button type="button" id="sample-open"${user.news ? '' : ' disabled'}>소식 견본 보기</button></p>
<p><label><input type="checkbox" name="shown"${user.shown ? ' checked' : ''}> 문 앞 화면에 이름 보이기</label><br><small>끄면 문 앞 화면 어디에서나 이름 대신 ‘회원’으로 나옵니다.</small></p>
<button>저장</button> <span id="unsaved" hidden>저장하지 않은 것이 있습니다</span></form>
<h2>이 기기</h2><p><label><input type="checkbox" id="large"> 큰 글씨</label></p>
<dialog id="sample" aria-labelledby="sample-title"><h2 id="sample-title">소식 견본</h2><p>첫 화면에 자리가 남은 강습이 날짜 순으로 나옵니다.</p><button type="button" id="sample-close">닫기</button></dialog>`,
    };
}
export function settingsRoutes() {
    return [
        ['GET', '/settings', ({ user }) => settingsPage(user)],
        [
            'POST',
            '/settings',
            ({ user, form, say, go }) => {
                if (!STARTS.some(([to]) => to === form.start))
                    throw new Refusal('없는 화면입니다.');
                user.start = form.start;
                user.news = form.news === 'on';
                user.shown = form.shown === 'on';
                say('저장했습니다.');
                go('/settings');
            },
        ],
    ];
}
