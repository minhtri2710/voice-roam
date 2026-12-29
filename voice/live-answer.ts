// The answer in a conversation's view, for reading it aloud. That a text is over once a tool call follows it is from badlogic's
// pi-roam-voice (see THIRD_PARTY_NOTICES.md).
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationView, LiveState } from "@earendil-works/pi-roam/v1/web";
import type { Answer } from "./live-mode.ts";

type Message = {
	readonly role: string;
	readonly content: readonly { readonly type: string; readonly text?: string }[];
};
const textOf = (message: Message | undefined) =>
	message?.role === "assistant"
		? message.content.flatMap(({ type, text }) => (type === "text" && text ? [text] : [])).join("\n\n")
		: "";

/** The newest answer of a conversation, and the one being written. */
export function answerIn(view: ConversationView | undefined): Answer {
	const live = view?.docs["pi.live"] as LiveState | undefined;
	const newest = view?.entries.findLast(({ model }) => textOf(model?.[0] as Message | undefined) !== "");
	const writing = live?.generation?.message as Message | undefined;
	const partial = textOf(writing) || undefined;
	return {
		id: Number(newest?.id ?? 0),
		done: newest && textOf(newest.model?.[0] as Message | undefined),
		partial,
		closed: partial !== undefined && writing?.content.at(-1)?.type !== "text",
		busy: live?.run !== undefined,
		newest: Number(view?.entries.at(-1)?.id ?? 0),
		asked: (view?.entries ?? [])
			.filter((entry) => inputAuthor(entry)?.kind === "person")
			.map(({ id }) => id)
			.join(" "),
	};
}
