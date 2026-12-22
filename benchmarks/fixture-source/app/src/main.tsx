import { createRoot } from 'react-dom/client';
import { loadSession } from './api/session.js';
import { App } from './app.js';
import { BrowserRouter } from './router/index.js';
import { SessionProvider } from './session/session.js';

const root = document.querySelector('#root');
if (!root) throw new Error('#root가 없다');
const session = await loadSession();
createRoot(root).render(
    <SessionProvider value={session}>
        <BrowserRouter>
            <App />
        </BrowserRouter>
    </SessionProvider>
);
