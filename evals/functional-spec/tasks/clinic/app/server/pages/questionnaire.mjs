import { esc, input, radios } from '../web/html.mjs';
import { describeVisit } from './parts.mjs';

export function questionnairePage(store, visit) {
    const { id, kind, answers = {} } = visit;
    const temperature =
        kind === 'shot'
            ? input(
                  '오늘 체온',
                  'temperature',
                  answers.temperature,
                  'type="number" step="0.1" required'
              )
            : input('언제부터 아팠나요', 'since', answers.since, 'required');
    return `<h1>문진표</h1><p>${esc(describeVisit(store, visit))}</p>
<form method="post" action="/visits/${id}/form" data-draft="${id}">${temperature}
${radios(
    '알레르기',
    'allergy',
    [
        ['none', '없음'],
        ['yes', '있음'],
    ],
    answers.allergy
)}
<div data-detail>${input('어떤 알레르기인가요', 'allergyDetail', answers.allergyDetail)}</div>
${input('먹는 약', 'medicine', answers.medicine)}<button>내기</button></form>
<script type="module" src="/form.js"></script>`;
}
