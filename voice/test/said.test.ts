// What was said counts for its person, its session and one message.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { CallerKey, SessionId } from "@earendil-works/pi-roam/v1";
import { SaidWords } from "../said.ts";

const [ann, ben] = ["ann", "ben"] as unknown as [CallerKey, CallerKey];
const [goat, hen] = ["goat", "hen"] as unknown as [SessionId, SessionId];
const TEXT = "Check the build of the shop";
let id = 0;
const sent = (text: string) => ({ id: ++id, at: Date.now() + 1, text, person: "ann" });

it("counts for the same person in the same session, once", () => {
	const said = new SaidWords();
	said.add(ann, goat, TEXT);
	assert.equal(said.isIn(ben, goat, sent(TEXT)), false);
	assert.equal(said.isIn(ann, hen, sent(TEXT)), false);
	const first = sent(TEXT);
	assert.equal(said.isIn(ann, goat, first), true);
	assert.equal(said.isIn(ann, goat, first), true, "asked again");
	assert.equal(said.isIn(ann, goat, sent(TEXT)), false);
});

it("uses up all turns that talking live sent as one message", () => {
	const said = new SaidWords();
	said.add(ann, goat, "Check the build");
	said.add(ann, goat, "and then tell me what is still open in the shop");
	assert.equal(said.isIn(ann, goat, sent("Check the build and then tell me what is still open in the shop")), true);
	assert.equal(said.isIn(ann, goat, sent("Check the build")), false);
});

it("counts both of two turns that waited for a busy agent and came together", () => {
	for (const [one, other] of [
		["Stop", "Stop"],
		["Check the build of the shop", "Check the build"],
	] as const) {
		const said = new SaidWords();
		said.add(ann, goat, one);
		said.add(ann, goat, other);
		assert.equal(said.isIn(ann, goat, sent(one)), true);
		assert.equal(said.isIn(ann, goat, sent(other)), true);
		assert.equal(said.isIn(ann, goat, sent(other)), false);
	}
});

it("counts a turn that Hex heard differently as one, whichever text was sent", () => {
	for (const [one, other] of [
		["Quillon czech bilt", TEXT],
		[TEXT, "Quillon czech bilt"],
	] as const) {
		const said = new SaidWords();
		said.heardAs(said.add(ann, goat, "Quillon czech bilt"), TEXT);
		assert.equal(said.isIn(ann, goat, sent(one)), true);
		assert.equal(said.isIn(ann, goat, sent(other)), false);
	}
});

it("counts what talking live sent by its id, whatever its words, and uses its words up", () => {
	const said = new SaidWords();
	const one = said.add(ann, goat, TEXT)!;
	said.sends(ann, goat, "live:1", [one]);
	const [live, typed] = [sent("Something else"), sent(TEXT)];
	said.placed(ann, goat, [{ request: "live:1", entry: live.id }]);
	assert.equal(said.isIn(ann, goat, live), true);
	assert.equal(said.isIn(ann, goat, live), true, "asked again");
	assert.equal(said.isIn(ben, goat, live), false);
	assert.equal(said.isIn(ann, hen, live), false);
	assert.equal(said.isIn(ann, goat, typed), false, "typed afterwards");
});

it("counts by its words what talking live couldn't send and the person did", () => {
	const said = new SaidWords();
	said.sends(ann, goat, "live:1", [said.add(ann, goat, TEXT)!]);
	assert.equal(said.isIn(ann, goat, sent(TEXT)), true);
});
