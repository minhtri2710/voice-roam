// Which text of a conversation's view is read, and when it is whole.
import assert from "node:assert/strict";
import { it } from "node:test";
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
});
