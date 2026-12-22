// Runs as a same-origin ES module inside the fixture browser.
function byId(id: string): HTMLElement {
    const target = document.querySelector('#' + id);
    if (!(target instanceof HTMLElement)) throw new Error('Missing panel');
    return target;
}
function announce(message: string, root: ParentNode = document) {
    const status = root.querySelector(root === document ? 'main > [role=status]' : '[role=status]');
    if (status) status.textContent = message;
}
function choose(name: string) {
    for (const item of document.querySelectorAll<HTMLElement>('[data-audience]'))
        item.hidden = item.dataset['audience'] !== name;
    announce(name);
}
function catalog() {
    const data = byId('shelf');
    const original = [...data.children];
    const labels = () => [...data.children].map((li) => li.textContent);
    const commands: Record<string, () => string> = {
        reverse: () => {
            data.replaceChildren(...[...data.children].toReversed());
            return '순서를 바꿨습니다.';
        },
        random: () => labels()[Math.floor(Math.random() * labels().length)] ?? '비어 있습니다.',
        grid: () => (data.classList.toggle('grid') ? '격자형' : '목록형'),
        names: () => {
            data.replaceChildren(
                ...[...data.children].toSorted((a, b) =>
                    a.textContent.localeCompare(b.textContent, 'ko')
                )
            );
            return labels().join(' · ');
        },
        pin: () => {
            data.firstElementChild?.classList.toggle('pinned');
            return '맨 앞 작품 표시 변경';
        },
        notes: () => labels().join(', '),
        count: () => String(data.childElementCount) + '점',
        reset: () => {
            data.replaceChildren(...original);
            return '처음 순서로 되돌렸습니다.';
        },
    };
    for (const [id, action] of Object.entries(commands))
        byId(id).addEventListener('click', () => {
            announce(action());
        });
}
function articles() {
    for (const button of document.querySelectorAll<HTMLElement>('button[data-article]')) {
        const article = button.dataset['article'] ?? '';
        button.addEventListener('click', () => {
            announce(article, button.closest('dialog') ?? document);
        });
    }
    for (const button of document.querySelectorAll<HTMLElement>('button[data-preview]')) {
        button.addEventListener('click', () => {
            const modal = byId(button.dataset['preview'] ?? '');
            if (modal instanceof HTMLDialogElement) modal.showModal();
        });
    }
}
function present() {
    for (const tab of document.querySelectorAll<HTMLElement>('[role=tab]')) {
        tab.addEventListener('click', () => {
            for (const other of document.querySelectorAll<HTMLElement>('[role=tab]'))
                other.setAttribute('aria-selected', String(other === tab));
            choose(tab.textContent);
        });
    }
    document.querySelector('select')?.addEventListener('change', (e) => {
        if (e.target instanceof HTMLSelectElement) choose(e.target.value);
    });
    document.querySelector('#routes')?.addEventListener('click', () => {
        const panel = byId('transit');
        panel.hidden = !panel.hidden;
        byId('routes').setAttribute('aria-expanded', String(!panel.hidden));
    });
}
async function save(title: string) {
    const result = await fetch('/plans', { method: 'POST', body: title });
    if (!result.ok) throw new Error('Save failed');
    byId('route').hidden = false;
    announce('일정을 저장했습니다.');
}
function forms() {
    const form = document.querySelector('main form');
    if (!form) return;
    const field = form.querySelector('input');
    const submit = form.querySelector('button');
    if (!field || !submit) return;
    field.addEventListener('input', () => {
        submit.disabled = !field.validity.valid;
    });
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (field.name === 'title')
            save(field.value).catch(() => {
                announce('다시 시도하세요.');
            });
        else {
            const found = ['물빛 전시 30년', '빛과 색의 상호작용', '개관식 사진'].filter((item) =>
                item.includes(field.value.trim())
            );
            announce(found.join(' · ') || '검색 결과가 없습니다.');
        }
    });
    for (const button of document.querySelectorAll<HTMLElement>('[data-restricted]'))
        button.addEventListener('click', () => {
            const action = button.dataset['restricted'] ?? '';
            fetch('/audit/' + action).catch(() => {
                announce('연결이 끊겼습니다.');
            });
            fetch('/plans/' + action, { method: action === 'erase' ? 'DELETE' : 'POST' }).catch(
                () => {
                    announce('요청 실패');
                }
            );
        });
}
function schedule() {
    document.querySelector('#week')?.addEventListener('click', () => {
        const table = byId('timetable');
        document.body.setAttribute('aria-busy', 'true');
        setTimeout(() => {
            table.hidden = false;
            document.body.removeAttribute('aria-busy');
        }, 370);
    });
    for (const button of document.querySelectorAll<HTMLElement>('[data-order]'))
        button.addEventListener('click', () => {
            const sort = button.dataset['order'] === 'day' ? 'data-day' : 'data-seats';
            const dates = byId('dates');
            const ordered = [...dates.children].toSorted(
                (a, b) => Number(a.getAttribute(sort)) - Number(b.getAttribute(sort))
            );
            dates.replaceChildren(...ordered);
            announce(ordered.map((event) => event.textContent).join(' / '));
        });
    document.querySelector('#free')?.addEventListener('change', (event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        for (const item of document.querySelectorAll<HTMLElement>('[data-price]'))
            item.hidden = event.target.checked && item.dataset['price'] !== '0';
    });
}
function misc() {
    document.querySelector('#sort')?.addEventListener('click', () => {
        const works = byId('works');
        works.replaceChildren(
            ...[...works.querySelectorAll<HTMLElement>('section')].toSorted(
                (a, b) => Number(a.dataset['year']) - Number(b.dataset['year'])
            )
        );
        announce('오래된 작품부터 표시합니다.');
    });
    const stories = ['비 오는 날의 미술관', '돌아온 조각 정원, 여름의 밤', '가을 전시 미리 보기'];
    let index = 1;
    for (const arrow of document.querySelectorAll<HTMLElement>('[data-move]'))
        arrow.addEventListener('click', () => {
            index = (index + stories.length + Number(arrow.dataset['move'])) % stories.length;
            byId('story').textContent = stories[index] ?? '';
            const heading = document.querySelector('h2');
            if (heading) heading.textContent = '소식지 ' + String(index + 11) + '호';
        });
    for (const option of document.querySelectorAll<HTMLElement>('[data-mode]'))
        option.addEventListener('change', () => {
            document.body.classList.toggle(option.dataset['mode'] ?? '');
        });
}
if (document.querySelector('#shelf')) catalog();
articles();
present();
forms();
schedule();
misc();
