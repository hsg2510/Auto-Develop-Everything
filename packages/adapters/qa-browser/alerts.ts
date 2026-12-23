import type { BrowserContext, Dialog } from 'playwright';

interface Alert {
    readonly question: boolean;
    readonly message: string;
    read: boolean;
}

/** Accepts the dialogs of a page and remembers what they said, because they leave no trace. */
export class Alerts {
    #alerts: Alert[] = [];
    listen(context: BrowserContext): void {
        context.on('dialog', (dialog) => {
            void this.#answer(dialog);
        });
    }
    /** A new step begins. Whatever nobody has read yet stays. */
    begin(): void {
        this.#alerts = this.#alerts.filter(({ read }) => !read);
    }
    read(): readonly string[] {
        for (const alert of this.#alerts) alert.read = true;
        return this.#alerts.map(({ message }) => message);
    }
    /** An answered question such as "Delete milk?" is no text that is still on the page. */
    texts({ questions }: { readonly questions: boolean }): readonly string[] {
        return this.#alerts
            .filter(({ question }) => questions || !question)
            .map(({ message }) => message);
    }
    async #answer(dialog: Dialog): Promise<void> {
        const type = dialog.type();
        if (type !== 'beforeunload') {
            const message = dialog.message().slice(0, 1000);
            this.#alerts.push({ question: type !== 'alert', message, read: false });
        }
        await dialog.accept(dialog.defaultValue()).catch(() => {
            /* The page has gone together with its dialog. */
        });
    }
}
