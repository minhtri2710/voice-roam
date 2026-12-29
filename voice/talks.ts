// Who talks live now, by who they are: one talk a person, and each of their pages is told.
export class Talks {
	readonly #running = new Map<string, () => void>();
	readonly #pages = new Set<{ readonly key: string; readonly tell: (talking: boolean) => void }>();

	has(key: string): boolean {
		return this.#running.has(key);
	}

	/** `taken` is called once another talk of theirs begins; the one they have now ends. */
	begin(key: string, taken: () => void): void {
		this.#running.get(key)?.();
		this.#running.set(key, taken);
		this.#tell(key);
	}

	end(key: string, taken: () => void): void {
		if (this.#running.get(key) !== taken) return;
		this.#running.delete(key);
		this.#tell(key);
	}

	/** Calls `tell` now and at each change, until the answer is called. */
	follow(key: string, tell: (talking: boolean) => void): () => void {
		const page = { key, tell };
		this.#pages.add(page);
		tell(this.has(key));
		return () => this.#pages.delete(page);
	}

	#tell(key: string): void {
		for (const page of this.#pages)
			if (page.key === key)
				try {
					page.tell(this.has(key));
				} catch {
					// That page has just ended; the others still have to hear of it.
				}
	}
}
