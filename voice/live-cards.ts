// The answers to decision cards (the plugin Inbox) among the messages of a conversation: they come as the person's ordinary
// messages, yet he answered them while he talks, here or on another device. Only the server can tell them, so what follows a
// new message waits for that.
import type { Answer } from "./live-mode.ts";

/** Without the server's word within this, a message counts as typed. */
export const ASK_MS = 2_000;

export class Cards {
	readonly #ask: (entries: readonly number[]) => Promise<readonly number[]>;
	readonly #tell: (answer: Answer) => void;
	#waiting: Answer[] = [];
	#isPassing = false;
	/** The newest message that was asked about, or was there before. */
	#seen: number | undefined;
	readonly #cards = new Set<number>();

	/** `tell` gets each news in order, without the messages that answered a card. */
	constructor(ask: (entries: readonly number[]) => Promise<readonly number[]>, tell: (answer: Answer) => void) {
		this.#ask = ask;
		this.#tell = tell;
	}

	news(answer: Answer): void {
		this.#waiting.push(answer);
		if (!this.#isPassing) void this.#pass();
	}

	async #pass(): Promise<void> {
		this.#isPassing = true;
		for (let next = this.#waiting.shift(); next !== undefined; next = this.#waiting.shift()) {
			const messages = (next.asked ?? "").split(" ").map(Number);
			this.#seen ??= Math.max(...messages);
			const seen = this.#seen;
			const fresh = messages.filter((message) => message > seen);
			if (fresh.length > 0) {
				for (const card of await this.#answered(fresh)) this.#cards.add(card);
				this.#seen = Math.max(...fresh);
			}
			const others = messages.filter((message) => !this.#cards.has(message)).join(" ");
			this.#tell({ ...next, asked: others, card: Math.max(0, ...this.#cards) });
		}
		this.#isPassing = false;
	}

	#answered(entries: readonly number[]): Promise<readonly number[]> {
		return new Promise((resolve) => {
			const timer = setTimeout(() => resolve([]), ASK_MS);
			this.#ask(entries)
				.then(resolve, () => resolve([]))
				.finally(() => clearTimeout(timer));
		});
	}
}
