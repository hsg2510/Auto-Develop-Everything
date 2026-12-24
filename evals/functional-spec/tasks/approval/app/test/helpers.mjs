import { watchForNotices } from '../server/domain/notices.mjs';
import { createSeed } from '../server/seed/office.mjs';
import { Store } from '../server/store.mjs';

export function openStore() {
    const store = new Store(createSeed());
    watchForNotices(store);
    return store;
}
export function versionOf(request) {
    return { version: String(request.version) };
}
