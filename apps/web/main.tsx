import { createRoot } from 'react-dom/client';
import { config } from 'zod';
import { adoptToken } from './api.js';
import { App } from './app.js';

// The page forbids generated code, so the checks run without it.
config({ jitless: true });
adoptToken();
// Opening a new address in the same tab changes only the part after the hash.
globalThis.addEventListener('hashchange', () => {
    if (adoptToken()) location.reload();
});
const root = document.querySelector('#root');
if (!root) throw new Error('Expected a root element');
createRoot(root).render(<App />);
