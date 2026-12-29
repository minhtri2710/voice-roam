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

export type Said = {
	readonly key: CallerKey;
	readonly session: SessionId;
	/** When it was said; later, up to when the messages after it were looked through. */
	at: number;
	/** The words as macOS heard them, and as Hex did. */
	texts: (readonly string[])[];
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

	add(key: CallerKey, session: SessionId, text: string): Said | undefined {
		const words = wordsOf(text);
		if (words.length === 0) return undefined;
		const one: Said = { key, session, at: Date.now(), texts: [words] };
		this.#all = [...this.#all.slice(1 - KEPT), one];
		return one;
	}

	/** The same, heard once more: either text may be the one that is sent. */
	heardAs(one: Said | undefined, text: string): void {
		const words = wordsOf(text);
		if (one !== undefined && one.message === undefined && words.length > 0) one.texts.push(words);
	}

	/** Whether the person spoke this message of theirs. What was said counts for one message. */
	isIn(key: CallerKey, session: SessionId, { id, at, text }: Message): boolean {
		const mine = this.#all.filter((one) => one.key === key && one.session === session);
		if (mine.some(({ message }) => message === id)) return true;
		// Each word of the message counts for one saying: turns that waited for a busy agent come together.
		let written = wordsOf(text);
		let isFound = false;
		for (const one of mine) {
			if (one.message !== undefined || one.at > at) continue;
			for (const words of one.texts) {
				const left = [...written];
				for (const word of words) if (left.includes(word)) left.splice(left.indexOf(word), 1);
				if ((written.length - left.length) / words.length < SHARE) continue;
				[one.message, one.texts, written, isFound] = [id, [], left, true];
				break;
			}
		}
		return isFound;
	}

	/**
	 * Whether the person spoke the message that the answer of `answeredAt` followed; without a time, the newest message.
	 * Reports of subagents and other plugins' news are messages too. The person's messages before it come first: one of
	 * them may have used up what was said, though nobody asked for its answer.
	 */
	async isAnswered(
		key: CallerKey,
		person: string,
		session: SessionId,
		answeredAt: number | undefined,
		root: Call,
	): Promise<boolean> {
		const open = this.#all.filter((one) => one.key === key && one.session === session && one.message === undefined);
		const since = open[0]?.at ?? Number.POSITIVE_INFINITY;
		const messages = await messagesBefore(session, answeredAt, since, root);
		let isSpoken = false;
		for (const one of messages.toReversed()) isSpoken = one.person === person && this.isIn(key, session, one);
		for (const one of open) one.at = Math.max(one.at, messages[0]?.at ?? 0);
		return isSpoken;
	}
}

/** The message the answer followed, then those before it as far back as `since`. */
async function messagesBefore(
	session: SessionId,
	answeredAt: number | undefined,
	since: number,
	root: Call,
): Promise<Message[]> {
	const messages: Message[] = [];
	const { activity } = await root.get(Workspace, { workspace: session as unknown as WorkspaceId });
	// A followed member: it has a value only while it is watched.
	const facts = activity && (await until(activity, () => true, root));
	const summary = facts?.summary as SessionSummary | null | undefined;
	const conversation: ConversationKey = summary?.main ?? ROOT_MAIN;
	const held = withTicks(await root.get(AgentConversation, { session, conversation }), "read");
	if (held === undefined) return messages;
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
			if (messages.length > 0 && first.timestamp < since) return messages;
			const parts = typeof first.content === "string" ? [] : saidParts(first.content, entry);
			messages.push({
				id: entry.id,
				at: first.timestamp,
				text: parts[0]?.text ?? "",
				person: author.kind === "person" ? author.person : undefined,
			});
		}
		if (messages.length > 0 && since === Number.POSITIVE_INFINITY) return messages;
		const oldest = read[0]?.id;
		if (!more || oldest === undefined || oldest <= 1) return messages;
		maxEntry = oldest - 1;
	}
	return messages;
}
