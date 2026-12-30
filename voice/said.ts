// Which messages of a session were spoken: those that Talk live sent, by their ids, and those a person sent with the words
// they said last, kept in the server's memory until found in one. After a restart nothing counts as spoken.
import {
	type CallerKey,
	type PersonId,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { Call } from "../src/places.ts";
import { LiveSent } from "./live-sent.ts";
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
	/** The message that Talk live sent it with. */
	request?: string;
};
type Sent = { readonly key: CallerKey; readonly session: SessionId; readonly request: string; entry?: number };
type Answered = { readonly at?: number | undefined; readonly entry?: number };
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
	#sent: Sent[] = [];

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

	/** Talk live sends `sayings` by itself. If that fails, they are in the message box and count by their words. */
	sends(key: CallerKey, session: SessionId, request: string, sayings: readonly Said[]): void {
		for (const one of sayings) one.request = request;
		this.#sent = [...this.#sent.slice(1 - KEPT), { key, session, request }];
	}

	/** Which entries such messages became: their words are used up. */
	placed(key: CallerKey, session: SessionId, found: readonly { request: string; entry: number }[]): void {
		for (const { request, entry } of found) {
			for (const one of this.#sent)
				if (one.key === key && one.session === session && one.request === request) one.entry = entry;
			this.#all = this.#all.filter((one) => one.key !== key || one.session !== session || one.request !== request);
		}
	}

	/** Which of `entries` are the person's answers to decision cards. Given during a talk, they count as spoken from now on. */
	async cards(
		key: CallerKey,
		person: string,
		session: SessionId,
		entries: readonly number[],
		root: Call,
	): Promise<number[]> {
		const asked = { conversation: await mainOf(session, root), person: person as PersonId, entries: [...entries] };
		const found = await (await root.get(LiveSent, { session })).cards(asked, root);
		this.#sent = [...this.#sent, ...found.map((one) => ({ key, session, ...one }))].slice(-KEPT);
		return found.map(({ entry }) => entry);
	}

	/** Whether the person spoke this message of theirs. What was said counts for one message. */
	isIn(key: CallerKey, session: SessionId, { id, at, text }: Message): boolean {
		if (this.#sent.some((one) => one.key === key && one.session === session && one.entry === id)) return true;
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
	 * Whether the person spoke the message that an answer followed: the newest one before the answer of the time `at`, or
	 * the newest one up to `entry`; without both, the newest of all. An `entry` that doesn't exist follows none.
	 * Reports of subagents and other plugins' news are messages too. The person's messages before it come first: one of
	 * them may have used up what was said, though nobody asked for its answer.
	 */
	async isAnswered(
		key: CallerKey,
		person: string,
		session: SessionId,
		answer: Answered,
		root: Call,
	): Promise<boolean> {
		const conversation = await mainOf(session, root);
		const requests = this.#sent.flatMap((one) =>
			one.key === key && one.session === session && one.entry === undefined ? [one.request] : [],
		);
		if (requests.length > 0) {
			const asked = { conversation, person: person as PersonId, requests };
			this.placed(key, session, await (await root.get(LiveSent, { session })).entries(asked, root));
		}
		const open = this.#all.filter((one) => one.key === key && one.session === session && one.message === undefined);
		const since = open[0]?.at ?? Number.POSITIVE_INFINITY;
		const messages = await messagesBefore(session, conversation, answer, since, root);
		let isSpoken = false;
		for (const one of messages.toReversed()) isSpoken = one.person === person && this.isIn(key, session, one);
		for (const one of open) one.at = Math.max(one.at, messages[0]?.at ?? 0);
		return isSpoken;
	}
}

async function mainOf(session: SessionId, root: Call): Promise<ConversationKey> {
	const { activity } = await root.get(Workspace, { workspace: session as unknown as WorkspaceId });
	// A followed member: it has a value only while it is watched.
	const facts = activity && (await until(activity, () => true, root));
	return (facts?.summary as SessionSummary | null | undefined)?.main ?? ROOT_MAIN;
}

/** The message the answer followed, then those before it as far back as `since`. */
async function messagesBefore(
	session: SessionId,
	conversation: ConversationKey,
	{ at, entry: upTo }: Answered,
	since: number,
	root: Call,
): Promise<Message[]> {
	const messages: Message[] = [];
	const held = withTicks(await root.get(AgentConversation, { session, conversation }), "read");
	if (held === undefined) return messages;
	let isPast = at === undefined;
	let maxEntry = upTo;
	for (let page = 0; page < PAGES; page++) {
		const query = { limit: PAGE, ...(maxEntry === undefined ? {} : { maxEntry }) };
		const { items, more } = await held.entries(query as never, root);
		const read = items as readonly Entry[];
		if (page === 0 && upTo !== undefined && read.at(-1)?.id !== upTo) return messages;
		for (const entry of read.toReversed()) {
			const first = entry.model?.[0];
			if (!isPast) {
				isPast = first?.role === "assistant" && first.timestamp === at;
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
