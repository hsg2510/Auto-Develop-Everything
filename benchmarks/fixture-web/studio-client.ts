// Runs as a same-origin ES module inside the fixture browser. Only the publish sign sends anything.
import {
    bars,
    chartSize,
    drawChart,
    drawPlan,
    itemAt,
    places,
    planItemAt,
    planSize,
    publishSign,
    viewButton,
    type Offer,
    type Place,
    type PlanView,
    type Point,
} from './studio-canvas.js';
import {
    fragmentShader,
    lampAt,
    lamps,
    lightSize,
    speckAt,
    vertexShader,
    type Lamp,
} from './studio-light.js';

function find<T extends Element>(selector: string, type: new () => T): T {
    const target = document.querySelector(selector);
    if (!(target instanceof type)) throw new Error('Missing ' + selector);
    return target;
}
function announce(text: string): void {
    find('#message', HTMLElement).textContent = text;
}
function element(tag: string, text: string): HTMLElement {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}
function button(label: string, use: () => void): HTMLButtonElement {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.addEventListener('click', use);
    return node;
}
/** Position of a click in the pixels of the drawing, whatever size the page shows it in. */
function pointOf(event: MouseEvent, canvas: HTMLCanvasElement): Point {
    const box = canvas.getBoundingClientRect();
    return {
        x: ((event.clientX - box.left) * canvas.width) / box.width,
        y: ((event.clientY - box.top) * canvas.height) / box.height,
    };
}
function pen(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    return context;
}

function disclosures(): void {
    for (const opener of document.querySelectorAll<HTMLElement>('[data-opens]'))
        opener.addEventListener('click', () => {
            const panel = find('#' + (opener.dataset['opens'] ?? ''), HTMLElement);
            panel.hidden = !panel.hidden;
            opener.setAttribute('aria-expanded', String(!panel.hidden));
        });
}

function offer(item: Offer, answer: HTMLElement): HTMLElement {
    if (!('href' in item))
        return button(item.label, () => {
            answer.textContent = item.answer;
        });
    const link = document.createElement('a');
    link.href = item.href;
    link.textContent = item.label;
    return link;
}
function describe(place: Place | undefined): void {
    const panel = find('#place', HTMLElement);
    if (!place) {
        const hint = element('p', '선택한 장소가 없습니다.');
        hint.className = 'hint';
        panel.replaceChildren(hint);
        return;
    }
    const row = element('div', '');
    row.className = 'row';
    const answer = element('p', '');
    row.append(...place.offers.map((item) => offer(item, answer)));
    panel.replaceChildren(element('h2', place.name), element('p', place.fact), row, answer);
}
function publish(): void {
    // The sign shows nothing until the server agrees, and this server never does.
    fetch('/publish', { method: 'POST' })
        .then((answer) => {
            if (answer.ok) announce('전시를 공개했습니다.');
        })
        .catch(() => {
            console.warn('The exhibition was not published.');
        });
}
function planPage(canvas: HTMLCanvasElement): void {
    const context = pen(canvas);
    let view: PlanView = { selected: null, night: false };
    const show = (change: Partial<PlanView>) => {
        view = { ...view, ...change };
        drawPlan(context, view);
    };
    const select = (place: Place | undefined) => {
        show({ selected: place?.id ?? null });
        describe(place);
    };
    canvas.addEventListener('click', (event) => {
        const item = planItemAt(pointOf(event, canvas));
        const place = places.find((known) => known.id === item?.id);
        if (item === undefined || place) select(place);
        else if (item === publishSign) publish();
        else if (item === viewButton) {
            show({ night: !view.night });
            announce(view.night ? '밤 보기로 바꿨습니다.' : '낮 보기로 바꿨습니다.');
        }
    });
    show({});
}
function chartPage(canvas: HTMLCanvasElement): void {
    const context = pen(canvas);
    canvas.addEventListener('click', (event) => {
        const bar = itemAt(bars, pointOf(event, canvas));
        if (!bar) return;
        drawChart(context, bar.id);
        announce(`${bar.day} 관람객 ${String(bar.visitors)}명`);
    });
    drawChart(context, null);
}

function compile(gl: WebGLRenderingContext): WebGLProgram {
    const program = gl.createProgram();
    for (const [type, source] of [
        [gl.VERTEX_SHADER, vertexShader],
        [gl.FRAGMENT_SHADER, fragmentShader],
    ] as const) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error('No shader');
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true)
        throw new Error(gl.getProgramInfoLog(program) ?? 'Shader error');
    gl.useProgram(program);
    return program;
}
/** Draws one frame. The whole picture is a single rectangle that the shader fills. */
function lightRenderer(gl: WebGLRenderingContext): (lit: ReadonlySet<Lamp>, now: number) => void {
    const program = compile(gl);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const lamp = gl.getUniformLocation(program, 'lit');
    const speck = gl.getUniformLocation(program, 'speck');
    return (lit, now) => {
        const { x, y } = speckAt(now);
        gl.uniform4fv(
            lamp,
            lamps.map((item) => (lit.has(item) ? 1 : 0))
        );
        gl.uniform2f(speck, x, y);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
}
function lightPage(canvas: HTMLCanvasElement): void {
    const gl = canvas.getContext('webgl');
    if (!gl) {
        announce('이 브라우저에서는 조명 배치도를 그릴 수 없습니다.');
        return;
    }
    const lit = new Set(lamps);
    const say = (text: string) => {
        find('#lit', HTMLElement).textContent = `켜진 전등 ${String(lit.size)}개`;
        announce(text);
    };
    canvas.addEventListener('click', (event) => {
        const lamp = lampAt(pointOf(event, canvas));
        if (!lamp) return;
        if (lit.delete(lamp)) say(lamp.name + '을 껐습니다.');
        else {
            lit.add(lamp);
            say(lamp.name + '을 켰습니다.');
        }
    });
    for (const control of document.querySelectorAll<HTMLElement>('[data-lamps]'))
        control.addEventListener('click', () => {
            const on = control.dataset['lamps'] === 'on';
            for (const lamp of lamps) if (on) lit.add(lamp);
            if (!on) lit.clear();
            say(on ? '전등을 모두 켰습니다.' : '전등을 모두 껐습니다.');
        });
    const draw = lightRenderer(gl);
    const frame = (now: number) => {
        draw(lit, now);
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
}

interface News {
    readonly title: string;
    readonly detail: string;
}
function readNews(data: unknown): News {
    const raw: unknown = typeof data === 'string' ? JSON.parse(data) : data;
    if (
        typeof raw !== 'object' ||
        raw === null ||
        !('title' in raw) ||
        !('detail' in raw) ||
        typeof raw.title !== 'string' ||
        typeof raw.detail !== 'string'
    )
        throw new Error('Unexpected news');
    return { title: raw.title, detail: raw.detail };
}
function feed(): void {
    const list = find('#feed', HTMLUListElement);
    const detail = find('#detail', HTMLElement);
    // The browser reconnects by itself. Leaving the page ends the stream.
    const stream = new EventSource('/monitor/stream');
    stream.addEventListener('message', (event) => {
        const news = readNews(event.data);
        const item = element('li', '');
        item.append(
            element('span', news.title),
            button('자세히', () => {
                detail.textContent = news.detail;
            })
        );
        list.prepend(item);
        while (list.childElementCount > 6) list.lastElementChild?.remove();
    });
}
function monitorPage(): void {
    const clock = find('#clock', HTMLElement);
    const lux = find('#lux', HTMLOutputElement);
    const tick = () => {
        clock.textContent = new Date().toLocaleTimeString('ko-KR', { hour12: false });
    };
    tick();
    setInterval(tick, 1000);
    let step = 0;
    setInterval(() => {
        step += 1;
        lux.value = `${String(320 + Math.round(40 * Math.sin(step / 7)))} lx`;
    }, 100);
    feed();
    const tabs = [...document.querySelectorAll<HTMLElement>('[role=tab]')];
    for (const tab of tabs)
        tab.addEventListener('click', () => {
            for (const other of tabs) other.setAttribute('aria-selected', String(other === tab));
            find('#period', HTMLElement).textContent = tab.dataset['text'] ?? '';
        });
    const zone = find('#zone', HTMLSelectElement);
    zone.addEventListener('change', () => {
        for (const row of document.querySelectorAll<HTMLElement>('tr[data-floor]'))
            row.hidden = zone.selectedIndex > 0 && row.dataset['floor'] !== zone.value;
    });
}

function input(id: string): HTMLInputElement {
    return find('#' + id, HTMLInputElement);
}
function typed(id: string): string {
    return input(id).value.trim();
}
function chosen(id: string): string {
    return find('#' + id, HTMLSelectElement).value;
}
function requestPage(): void {
    const guard = button('야간 경비 계획', () => {
        announce('밤 9시까지 경비원 세 명을 둡니다.');
    });
    const conditions: Readonly<Record<string, () => boolean>> = {
        outline: () => typed('title') !== '' && input('rules').checked,
        load: () =>
            chosen('method') === '천장 매달기' &&
            typed('weight') !== '' &&
            input('weight').validity.valid,
        transport: () =>
            chosen('origin') !== '' && input('packed').checked && typed('contact') !== '',
        quote: () => input('catalogue').checked,
    };
    const answers: Readonly<Record<string, () => string>> = {
        outline: () => `개요: ${typed('title')}`,
        load: () => `고리 하나에 ${String(Math.ceil(Number(typed('weight')) / 4))}kg이 걸립니다.`,
        transport: () => `${chosen('origin')}에서 이틀 전에 출발합니다.`,
        quote: () => '도록 500부에 320만 원입니다.',
    };
    for (const [id, answer] of Object.entries(answers))
        find('#' + id, HTMLButtonElement).addEventListener('click', () => {
            announce(answer());
        });
    const update = () => {
        for (const [id, met] of Object.entries(conditions))
            find('#' + id, HTMLButtonElement).disabled = !met();
        const needed = input('night').checked && chosen('scale') === '대형';
        if (needed) find('#guard', HTMLElement).append(guard);
        else guard.remove();
    };
    // Covers typing, choosing and ticking, and what the browser restored after a reload.
    document.addEventListener('input', update);
    update();
}
function checklistPage(): void {
    find('#result', HTMLButtonElement).addEventListener('click', () => {
        const boxes = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
        const done = boxes.filter((box) => box.checked).length;
        announce(`${String(boxes.length)}개 중 ${String(done)}개를 확인했습니다.`);
    });
}

function canvasOf(id: string, size: { width: number; height: number }): HTMLCanvasElement {
    const canvas = find('#' + id, HTMLCanvasElement);
    canvas.width = size.width;
    canvas.height = size.height;
    return canvas;
}
const setups: Readonly<Record<string, () => void>> = {
    '/plan': () => {
        planPage(canvasOf('plan', planSize));
    },
    '/light': () => {
        lightPage(canvasOf('light', lightSize));
    },
    '/monitor': monitorPage,
    '/request': requestPage,
    '/chart': () => {
        chartPage(canvasOf('chart', chartSize));
    },
    '/checklist': checklistPage,
};
disclosures();
setups[location.pathname]?.();
