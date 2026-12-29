// Which text of a conversation's view is read, and when it is whole.
import assert from "node:assert/strict";
import { it } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { answerIn } from "../live-answer.ts";

const text = (said: string) => ({ type: "text", text: said });
const CALL = { type: "toolCall", id: "one", name: "read", arguments: {} };
const view = (content: readonly object[] | undefined, entries: readonly object[] = []) =>
	({
		entries,
		docs: { "pi.live": { run: {}, generation: content && { message: { role: "assistant", content } } } },
	}) as never;

it("takes a text for whole once a tool call follows it", () => {
	const now = (content: readonly object[] | undefined) => {
		const { partial, closed } = answerIn(view(content));
		return [partial, closed];
	};
	assert.deepEqual(now([text("I look at the build.")]), ["I look at the build.", false]);
	assert.deepEqual(now([text("I look at the build."), CALL]), ["I look at the build.", true]);
	assert.deepEqual(now([text("One."), CALL, text("Two")]), ["One.\n\nTwo", false]);
	assert.deepEqual(now([CALL]), [undefined, false]);
	assert.deepEqual(now(undefined), [undefined, false]);
});

it("gives the newest finished answer that has words", () => {
	const entry = (id: number, content: readonly object[]) => ({ id, model: [{ role: "assistant", content }] });
	const { id, done } = answerIn(view(undefined, [entry(3, [text("Done.")]), entry(5, [CALL])]));
	assert.deepEqual([id, done], [3, "Done."]);
	assert.equal(answerIn(undefined).id, 0);
	assert.equal(answerIn(view(undefined, [entry(3, [text("Done.")]), entry(5, [CALL])])).newest, 5);
	assert.equal(answerIn(undefined).newest, 0);
});

it("tells which messages people sent, and none of an agent, a plugin or the model", () => {
	const by = (id: number, author: object) => ({ id, kind: INPUT_ENTRY, data: { author }, model: [] });
	const ann = { kind: "person", person: "ann", name: "Ann" };
	const entries = [
		by(1, ann),
		{ id: 2, kind: "pi.assistant", model: [{ role: "assistant", content: [text("Done.")] }] },
		by(3, { kind: "agent", session: "other", name: "Goat" }),
		by(4, { kind: "subagent", conversation: "5", name: "helper", outcome: "answered" }),
		by(5, { kind: "plugin", plugin: "beowulf.voice", name: "Voice" }),
		by(6, { kind: "person", person: "bob", name: "Bob" }),
		{ id: 7, kind: "a.widget", data: { harness: "drawn", author: ann, drawn: {} }, model: [] },
		{ id: 8, kind: "a.note", data: { author: ann } },
	];
	assert.equal(answerIn(view(undefined, entries)).asked, "1 6 7");
	assert.equal(answerIn(view(undefined)).asked, "");
	assert.equal(answerIn(undefined).asked, "");
});
