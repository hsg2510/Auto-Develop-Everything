/** 한 곳에서 일어난 일을 다른 기능에 알린다. 붙인 순서대로 바로 부른다. */
export class Events {
    #listeners = new Map();

    on(name, listener) {
        this.#listeners.set(name, [...(this.#listeners.get(name) ?? []), listener]);
    }
    emit(name, detail) {
        for (const listener of this.#listeners.get(name) ?? []) listener(detail);
    }
}
