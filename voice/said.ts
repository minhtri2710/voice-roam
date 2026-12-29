// Which messages of a session were spoken: what each person said last, kept in the server's memory until it is found in a
// message of theirs. After a restart nothing counts as spoken.
import {
	type CallerKey,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { Call } from "../src/places.ts";
import { wordsOf } from "./live-text.ts";

/** What of all people together is remembered. */
const KEPT = 200;
/** A message with this share of the words that were said is what was said, corrected. */
const SHARE = 0.5;
const PAGE = 100;
/** So far back the message is looked for that an answer followed. */
const PAGES = 20;

type Said = { readonly key: CallerKey; readonly session: SessionId; readonly at: number; words: readonly string[] } & {
	/** The message it was found in. */
	message?: number;
};
type Message = { readonly id: number; readonly at: number; readonly text: string; readonly person: string | undefined };
type Entry = {
	readonly id: number;
	readonly kind: string;
	readonly data?: unknown;
	readonly model?: readonly {
		readonly role: string;
		readonly timestamp: number;
		readonly content: string | readonly { readonly type: string; readonly text?: string }[];
	}[];
};

export class SaidWords {
	#all: Said[] = [];

	add(key: CallerKey, session: SessionId, text: string): void {
		const words = wordsOf(text);
		if (words.length > 0) this.#all = [...this.#all.slice(1 - KEPT), { key, session, at: Date.now(), words }];
	}

	/** Whether the person spoke this message of theirs. What was said counts for one message. */
	isIn(key: CallerKey, session: SessionId, { id, at, text }: Message): boolean {
		const mine = this.#all.filter((one) => one.key === key && one.session === session);
		if (mine.some(({ message }) => message === id)) return true;
		const written = new Set(wordsOf(text));
		const found = mine.filter(
			({ message, at: said, words }) =>
				message === undefined &&
				said <= at &&
				words.filter((word) => written.has(word)).length / words.length >= SHARE,
		);
		for (const one of found) [one.message, one.words] = [id, []];
		return found.length > 0;
	}

	/**
	 * Whether the person spoke the message that the answer of `answeredAt` followed; without a time, the newest message.
	 * Reports of subagents and other plugins' news are messages too.
	 */
	async isAnswered(
		key: CallerKey,
		person: string,
		session: SessionId,
		answeredAt: number | undefined,
		root: Call,
	): Promise<boolean> {
		const message = await messageBefore(session, answeredAt, root);
		return message?.person === person && this.isIn(key, session, message);
	}
}

async function messageBefore(
	session: SessionId,
	answeredAt: number | undefined,
	root: Call,
): Promise<Message | undefined> {
	const { activity } = await root.get(Workspace, { workspace: session as unknown as WorkspaceId });
	// A followed member: it has a value only while it is watched.
	const facts = activity && (await until(activity, () => true, root));
	const summary = facts?.summary as SessionSummary | null | undefined;
	const conversation: ConversationKey = summary?.main ?? ROOT_MAIN;
	const held = withTicks(await root.get(AgentConversation, { session, conversation }), "read");
	if (held === undefined) return undefined;
	let isPast = answeredAt === undefined;
	let maxEntry: number | undefined;
	for (let page = 0; page < PAGES; page++) {
		const query = { limit: PAGE, ...(maxEntry === undefined ? {} : { maxEntry }) };
		const { items, more } = await held.entries(query as never, root);
		const read = items as readonly Entry[];
		for (const entry of read.toReversed()) {
			const first = entry.model?.[0];
			if (!isPast) {
				isPast = first?.role === "assistant" && first.timestamp === answeredAt;
				continue;
			}
			const author = inputAuthor(entry);
			if (author === undefined || first === undefined) continue;
			const parts = typeof first.content === "string" ? [] : saidParts(first.content, entry);
			return {
				id: entry.id,
				at: first.timestamp,
				text: parts[0]?.text ?? "",
				person: author.kind === "person" ? author.person : undefined,
			};
		}
		const oldest = read[0]?.id;
		if (!more || oldest === undefined || oldest <= 1) return undefined;
		maxEntry = oldest - 1;
	}
	return undefined;
}
