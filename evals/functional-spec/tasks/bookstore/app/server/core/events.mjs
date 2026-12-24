/** 한 기능에서 일어난 일을 다른 기능에 알린다. 먼저 등록한 쪽이 먼저 받는다. */
export class Events {
    #listeners = new Map();

    on(name, listener) {
        const known = this.#listeners.get(name) ?? [];
        this.#listeners.set(name, [...known, listener]);
    }
    emit(name, detail) {
        for (const listener of this.#listeners.get(name) ?? []) listener(detail);
    }
}
