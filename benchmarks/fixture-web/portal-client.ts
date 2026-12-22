// Runs as a same-origin ES module on the member pages. Lists are drawn by the server.
function main(): HTMLElement {
    const target = document.querySelector('main');
    if (!target) throw new Error('Missing content');
    return target;
}
function announce(message: string) {
    const status = document.querySelector('main > [role=status]');
    if (status) status.textContent = message;
}
function dialog(): HTMLDialogElement | undefined {
    const target = document.querySelector('#remove');
    return target instanceof HTMLDialogElement ? target : undefined;
}
async function refresh() {
    const answer = await fetch(location.href);
    if (!answer.ok || answer.redirected) throw new Error('Refresh failed');
    const next = new DOMParser().parseFromString(await answer.text(), 'text/html');
    main().replaceChildren(...(next.querySelector('main')?.childNodes ?? []));
}
function explanation(data: unknown): string {
    return typeof data === 'object' &&
        data !== null &&
        'message' in data &&
        typeof data.message === 'string'
        ? data.message
        : '다시 시도해 주세요.';
}
async function send(method: string, path: string, done: string, body?: object) {
    const answer = await fetch(path, {
        method,
        ...(body
            ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
            : {}),
    });
    dialog()?.close();
    if (!answer.ok) {
        const data: unknown = await answer.json();
        announce(explanation(data));
        return;
    }
    await refresh();
    announce(done);
}
function submit(method: string, path: string, done: string, body?: object) {
    send(method, path, done, body).catch(() => {
        dialog()?.close();
        announce('연결이 끊겼습니다. 잠시 뒤 다시 시도해 주세요.');
    });
}
function confirmRemoval(button: HTMLElement) {
    const target = dialog();
    const heading = target?.querySelector('h2');
    if (!target || !heading) return;
    const name = button.closest('tr')?.querySelector('th')?.textContent ?? '';
    heading.textContent = `‘${name}’ 프로젝트를 삭제할까요?`;
    target.dataset['project'] = button.dataset['remove'] ?? '';
    target.showModal();
}
function reveal(button: HTMLElement) {
    const panel = document.querySelector('#' + (button.dataset['reveals'] ?? ''));
    if (!(panel instanceof HTMLElement)) return;
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
}
const commands: Readonly<Record<string, (button: HTMLElement, value: string) => void>> = {
    article: (_button, value) => {
        announce(value);
    },
    reveals: (button) => {
        reveal(button);
    },
    remove: (button) => {
        confirmRemoval(button);
    },
    cancel: () => {
        dialog()?.close();
    },
    confirm: () => {
        const id = dialog()?.dataset['project'] ?? '';
        submit('DELETE', '/projects/' + id, '프로젝트를 삭제했습니다.');
    },
    complete: (_button, id) => {
        submit('PATCH', '/tasks/' + id, '작업을 마쳤습니다.');
    },
    discard: (_button, id) => {
        submit('DELETE', '/tasks/' + id, '작업을 삭제했습니다.');
    },
    share: (_button, id) => {
        submit('POST', `/projects/${id}/share`, '공유했습니다.');
    },
};
document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button');
    if (!button) return;
    for (const [key, command] of Object.entries(commands)) {
        const value = button.dataset[key];
        if (value !== undefined) command(button, value);
    }
});
document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const path = form.dataset['create'];
    if (path === undefined) return;
    event.preventDefault();
    submit('POST', path, form.dataset['done'] ?? '', Object.fromEntries(new FormData(form)));
});
document.addEventListener('change', (event) => {
    if (!(event.target instanceof HTMLSelectElement) || event.target.id !== 'filter') return;
    const remaining = event.target.selectedIndex === 1;
    for (const row of document.querySelectorAll<HTMLElement>('tr[data-finished]'))
        row.hidden = remaining;
    announce(remaining ? '남은 작업만 표시합니다.' : '모든 작업을 표시합니다.');
});

function awaitDevice(next: string) {
    const timer = setInterval(() => {
        fetch('/session/device')
            .then((answer) => {
                if (answer.status !== 200) return;
                clearInterval(timer);
                location.assign(next);
            })
            .catch(() => {
                clearInterval(timer);
                announce('연결이 끊겼습니다. 화면을 새로 고쳐 주세요.');
            });
    }, 700);
}
const device = document.querySelector('#device');
if (device instanceof HTMLElement) awaitDevice(device.dataset['next'] ?? '/');
