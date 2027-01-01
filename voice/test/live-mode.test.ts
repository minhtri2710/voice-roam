// The turns of the live mode, driven by pieces of sound: a tenth of a second each is its only clock.
import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import {
	type Answer,
	CANCEL_MS,
	LiveMode,
	PAUSE_MS,
	PIECE_MS,
	type Ports,
	SHOWS_MS,
	SILENCE_MS,
} from "../live-mode.ts";

const ANSWER = "The build is green. Two jobs run in the Shop project. One question waits for you about the cart.";
const PAUSE = PAUSE_MS / PIECE_MS;
const CANCEL = CANCEL_MS / PIECE_MS;

let mode: LiveMode;
let sent: string[];
let box: string[];
let heardBy: ("sound" | "silence")[];
let spoken: string[];
/** By which entry each of them is looked up. */
let entries: number[];
let stopped: number;
let ended: (string | undefined)[];
/** What the recognizer says at the next close; the words told last without one. */
let closes: (string | Promise<string>)[];
let words: string;
let closed: number;
let hex: (() => Promise<string | null>) | undefined;
let sendFails: boolean;
/** Ends the sentence that plays now. */
let playedOut: (() => void) | undefined;
let playedLevel: number;
/** Makes the sentence that was asked for last, where a case holds that back. */
let makes: (() => void) | undefined;
let isSlow: boolean;
/** What comes of a sentence instead of its sound. */
let makesOf: ((text: string) => Uint8Array | null) | undefined;
/** The page can't play it, or plays it and can't go on once it is stopped. */
let playFails: boolean | "stopped";

const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};
/** `count` pieces of one level. */
const pieces = async (count: number, level: number | (() => number)) => {
	for (let at = 0; at < count; at++) {
		mode.piece(new Float32Array(1_600).fill(typeof level === "number" ? level : level()));
		await settle();
	}
};
const quiet = (count: number) => pieces(count, 0.001);
const loud = (count: number) => pieces(count, 0.1);
const hears = (text: string) => {
	words = text;
	mode.heard({ turn: closed, text });
};
const says = async (text: string) => {
	await loud(5);
	hears(text);
	await loud(2);
};
const NEW: Answer = { id: 0, partial: undefined, done: undefined, busy: false, newest: 0 };
/** The answer as it is now; its own entry is the newest one unless the case says otherwise. */
const tells = (now: Omit<Answer, "newest"> & { readonly newest?: number }) => mode.answer({ newest: now.id, ...now });
const make = (over: Partial<ConstructorParameters<typeof LiveMode>[1]> = {}, before = NEW) => {
	const ports: Ports = {
		hear: (sound) => void heardBy.push(sound.some((sample) => sample !== 0) ? "sound" : "silence"),
		close: async () => {
			const text = await (closes.shift() ?? words);
			const turn = closed++;
			hears("");
			return { turn, text };
		},
		hex: () => hex!(),
		say: async (text, entry) => {
			spoken.push(text);
			entries.push(entry);
			if (isSlow)
				await new Promise<void>((resolve) => {
					makes = resolve;
				});
			return makesOf === undefined ? new Uint8Array(1) : makesOf(text);
		},
		play: () =>
			new Promise<void>((resolve, reject) => {
				if (playFails === true) reject(new Error("can't be played"));
				playedOut = () => {
					playedOut = undefined;
					if (playFails) reject(new Error("stopped"));
					else resolve();
				};
			}),
		playing: () => playedLevel,
		quiet: () => {
			stopped++;
			playedOut?.();
		},
		send: async (text) => {
			if (sendFails) throw new Error("refused");
			sent.push(text);
		},
		box: (text) => void box.push(text),
		changed: () => {},
		ended: (why) => void ended.push(why),
	};
	const made = new LiveMode(ports, { language: "en", speaks: true, hex: hex !== undefined, ...over });
	made.answer(before);
	return made;
};
beforeEach(() => {
	[sent, box, heardBy, spoken, entries, ended, closes] = [[], [], [], [], [], [], []];
	[closed, isSlow, makes, makesOf, playFails] = [0, false, undefined, undefined, false];
	[words, stopped, hex, sendFails, playedOut, playedLevel] = ["", 0, undefined, false, undefined, 0.1];
	mode = make();
});
/** Reads the answer aloud to its end while the microphone hears `level`. */
const readOut = async (text: string, level: number) => {
	tells({ id: ++answers, partial: undefined, done: text, busy: false });
	await settle();
	for (let sentence = 0; sentence < 10; sentence++) {
		await quiet(1);
		if (playedOut === undefined) break;
		await pieces(12, level);
		playedOut?.();
		await settle();
	}
	await quiet(15);
};
let answers = 0;

it("shows the words, and sends them once after a pause and a second to cancel", async () => {
	await quiet(5);
	await says("Check the build");
	assert.deepEqual([mode.shown.live, mode.shown.words], ["listening", "Check the build"]);
	await quiet(PAUSE - 1);
	assert.equal(mode.shown.live, "listening");
	await quiet(1);
	assert.deepEqual([mode.shown.live, mode.shown.words], ["sending", "Check the build"]);
	await quiet(CANCEL - 1);
	assert.deepEqual(sent, []);
	await quiet(1);
	assert.deepEqual([sent, mode.shown.live, mode.shown.words], [["Check the build"], "thinking", ""]);
	await quiet(50);
	assert.deepEqual([sent, box], [["Check the build"], []]);
});

it("sends nothing when he goes on in that second: his words join the same turn", async () => {
	await says("Check the build");
	await quiet(PAUSE + 5);
	assert.equal(mode.shown.live, "sending");
	await loud(2);
	assert.equal(mode.shown.live, "listening");
	hears("of the shop");
	assert.equal(mode.shown.words, "Check the build of the shop");
	await loud(3);
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build of the shop"]);
});

it("waits when he begins to speak at the very end of that second", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL - 1);
	await loud(1);
	assert.deepEqual([sent, mode.shown.live], [[], "sending"]);
	await loud(1);
	assert.deepEqual([sent, mode.shown.live], [[], "listening"]);
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build"], "and a cough alone only puts it off");
});

it("joins the turn also when macOS is late with the first part", async () => {
	const { promise, resolve } = Promise.withResolvers<string>();
	closes = [promise];
	await says("Check the bill");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual(sent, [], "nothing goes before its last text is there");
	await loud(3);
	resolve("Check the build");
	await settle();
	hears("of the shop");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build of the shop"]);
});

it("drops what wasn't sent when the reader ends it, also a last text that comes late", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL - 1);
	assert.equal(mode.shown.live, "sending");
	mode.drop();
	await quiet(40);
	assert.deepEqual([sent, box, ended], [[], [], []]);
	mode = make();
	await says("Half a sen");
	mode.drop();
	mode.end();
	const { promise, resolve } = Promise.withResolvers<string>();
	closes = [promise];
	mode = make();
	await says("And the shop");
	await quiet(PAUSE + 1);
	mode.drop();
	resolve("And the shop");
	await settle();
	await quiet(40);
	assert.deepEqual([sent, box, ended], [[], [], []]);
});

it("can't take back what was sent when the reader ends it", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build"]);
	mode.drop();
	assert.deepEqual([sent, box], [["Check the build"], []]);
});

it("stops the reading when the reader ends it, and reads no more", async () => {
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	assert.equal(mode.shown.live, "speaking");
	const before = spoken.length;
	mode.drop();
	await quiet(5);
	tells({ id: 2, partial: undefined, done: "One more.", busy: false });
	await quiet(5);
	assert.deepEqual([stopped, spoken.length], [1, before]);
});

it("puts the text into the box when it can't be sent, or the mode ends before it is", async () => {
	sendFails = true;
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual([sent, box, mode.shown.note], [[], ["Check the build"], "notSent"]);
	await says("Half a sen");
	mode.end();
	mode.end();
	assert.deepEqual([box, ended], [["Check the build", "Half a sen"], [undefined]]);
	await loud(3);
	assert.equal(ended.length, 1);
});

it("takes Hex's text only within that second", async () => {
	hex = async () => "Check the build, Goat.";
	mode = make();
	await says("Check the build goat");
	await quiet(PAUSE);
	assert.equal(mode.shown.words, "Check the build, Goat.");
	await quiet(CANCEL);
	const late = Promise.withResolvers<string | null>();
	hex = () => late.promise;
	await says("And the shop");
	await quiet(PAUSE + CANCEL);
	late.resolve("And the Shop!");
	await settle();
	hex = async () => null;
	await says("Third");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build, Goat.", "And the shop", "Third"]);
});

it("reads the answer sentence by sentence while it is still being written, once", async () => {
	tells({ id: 1, partial: "The build is gre", done: undefined, busy: true });
	await quiet(2);
	assert.deepEqual([spoken, mode.shown.live], [[], "thinking"]);
	tells({ id: 1, partial: "The build is green. Two jobs", done: undefined, busy: true });
	await quiet(1);
	assert.deepEqual([spoken, mode.shown.live], [["The build is green."], "speaking"]);
	tells({ id: 2, partial: undefined, done: "The build is green. Two jobs run.", busy: false });
	await quiet(1);
	playedOut!();
	await quiet(2);
	assert.deepEqual(spoken, ["The build is green.", "Two jobs run."]);
	playedOut!();
	await quiet(20);
	assert.deepEqual([spoken.length, mode.shown.live], [2, "listening"]);
});

it("reads the sentence before a tool call while the tool runs, once", async () => {
	const look = "I look at the build.";
	tells({ id: 0, partial: look, done: undefined, busy: true });
	await quiet(1);
	assert.deepEqual(spoken, [], "it could go on");
	tells({ id: 0, partial: look, closed: true, done: undefined, busy: true });
	await quiet(1);
	assert.deepEqual([spoken, mode.shown.live], [[look], "speaking"]);
	tells({ id: 1, partial: undefined, done: look, busy: true });
	playedOut?.();
	await quiet(5);
	tells({ id: 1, partial: "It is green. Two", done: look, busy: true });
	await quiet(5);
	assert.deepEqual(spoken, [look, "It is green."]);
});

it("reads the first sentence of the next try when one was broken off and left nothing in the chat", async () => {
	tells({ id: 0, partial: "The build is green. Two", done: undefined, busy: true });
	await quiet(1);
	playedOut!();
	await quiet(2);
	tells({ id: 0, partial: undefined, done: undefined, busy: true });
	tells({ id: 0, partial: "I look again. Two jobs", done: undefined, busy: true });
	await quiet(2);
	assert.deepEqual(spoken, ["The build is green.", "I look again."]);
	playedOut!();
	tells({ id: 1, partial: undefined, done: "I look again. Two jobs run.", busy: false });
	await quiet(2);
	assert.deepEqual(spoken.slice(1), ["I look again.", "Two jobs run."]);
});

it("has to show anew that it doesn't hear itself when headphones come or go", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.001);
	assert.equal(mode.shown.over, true);
	mode.otherRoom();
	assert.equal(mode.shown.over, false);
	await readOut(ANSWER, 0.001);
	assert.equal(mode.shown.over, true);
});

it("doesn't listen while it reads as long as nothing shows that the echo is removed", async () => {
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	assert.equal(mode.shown.over, false);
	heardBy = [];
	await pieces(20, 0.05);
	assert.deepEqual([...new Set(heardBy)], ["silence"]);
	assert.equal(mode.shown.live, "speaking");
	mode.interrupt();
	assert.deepEqual([mode.shown.live, stopped], ["listening", 1]);
	await quiet(5);
	heardBy = [];
	await says("Shop");
	await quiet(PAUSE + CANCEL);
	assert.ok(heardBy.includes("sound"));
	assert.deepEqual([sent, spoken.length <= 2], [["Shop"], true], "a word of the answer is his once it is quiet");
});

it("lets him talk over it once a whole reading left the microphone quiet, and goes quiet then", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.05);
	assert.equal(mode.shown.over, false, "it heard itself");
	await readOut(ANSWER, 0.0015);
	assert.equal(mode.shown.over, true);
	tells({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(10);
	heardBy = [];
	const before = stopped;
	let turn = 0;
	playedLevel = 0.1;
	await pieces(6, () => (turn++ % 3 === 0 ? 0.02 : 0.1));
	hears("Stop and open a new ticket");
	await loud(1);
	assert.deepEqual([stopped, mode.shown.live], [before + 1, "listening"]);
	assert.ok(heardBy.every((one) => one === "sound"));
	await quiet(PAUSE + CANCEL);
	assert.deepEqual([sent, box], [["Stop and open a new ticket"], []]);
});

it("lets him talk over it after two seconds read into a quiet microphone, also while the answer is still written", async () => {
	const reads = async (count: number) => {
		mode = make();
		await quiet(10);
		tells({ id: 1, partial: "The build is green. Two jobs", done: undefined, busy: true });
		await quiet(1);
		await quiet(count);
		playedOut!();
		await quiet(2);
		return mode.shown.over;
	};
	assert.deepEqual([await reads(15), await reads(25)], [false, true]);
});

/** The microphone hears what is played, as loud and as quiet as it is. */
const echo = async () => {
	const levels = [0.1, 0.3, 0.02, 0.2, 0.01, 0.25, 0.15, 0.01, 0.3, 0.05];
	for (const level of [...levels, ...levels]) {
		playedLevel = level;
		await pieces(1, level * 0.3 + 0.001);
	}
};

it("never sends its own voice: what matches is dropped, what is in doubt stays in the box", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	assert.equal(mode.shown.over, true);
	tells({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await echo();
	hears("the build is green");
	playedLevel = 0;
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, box, mode.shown.over], [[], [], false], "and it stops listening while it reads");
	playedLevel = 0.1;
	mode = make();
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	tells({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await loud(10);
	hears("build is green stop please now go away");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, box], [[], ["build is green stop please now go away"]]);
	assert.equal(mode.shown.note, "unsure");
});

it("takes misheard words for its own when the microphone follows what is played", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	tells({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await echo();
	hears("zoo and high high and high");
	await quiet(1);
	assert.equal(stopped, 0, "it isn't him");
	playedLevel = 0;
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, mode.shown.over], [[], false]);
	assert.deepEqual(box, ["zoo and high high and high"]);
});

it("doesn't begin to read into his words", async () => {
	await says("Check the");
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await loud(3);
	assert.equal(playedOut, undefined);
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(PAUSE + CANCEL + 2);
	assert.deepEqual(sent, ["Check the"]);
	assert.notEqual(playedOut, undefined);
});

it("ends by itself after a long silence, but not while an answer is written or read", async () => {
	const long = SILENCE_MS / PIECE_MS;
	tells({ id: 1, partial: "The", done: undefined, busy: true });
	await quiet(long + 5);
	assert.deepEqual(ended, []);
	tells({ id: 1, partial: undefined, done: undefined, busy: false });
	await quiet(long);
	assert.deepEqual(ended, ["silence"]);
});

it("hears him over a steady noise", async () => {
	await pieces(40, 0.03);
	await pieces(5, 0.2);
	hears("Check the build");
	await pieces(PAUSE + CANCEL, 0.03);
	assert.deepEqual(sent, ["Check the build"]);
});

it("doesn't cut him off when he is already speaking as it starts", async () => {
	await loud(3);
	hears("Check");
	await loud(20);
	assert.deepEqual([mode.shown.live, sent], ["listening", []]);
	hears("Check the build");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build"]);
});

it("doesn't take late news of a turn that is over for new words", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	mode.heard({ turn: 0, text: "Check the build" });
	assert.equal(mode.shown.words, "");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual([sent, mode.shown.words], [["Check the build"], ""]);
});

it("doesn't read an answer that was there before it started", async () => {
	mode = make({}, { id: 7, partial: undefined, done: ANSWER, busy: false, newest: 7 });
	tells({ id: 7, partial: undefined, done: ANSWER, busy: false });
	await quiet(3);
	assert.deepEqual(spoken, []);
	tells({ id: 9, partial: undefined, done: "Yes.", busy: false });
	await quiet(3);
	assert.deepEqual(spoken, ["Yes."]);
});

it("keeps what he says in the answer's own words, where nothing came back of what was read", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	assert.equal(mode.shown.over, true);
	tells({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await loud(10);
	hears("the build is green");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, box, mode.shown.note], [[], ["the build is green"], "unsure"]);
});

it("hears him while the first sentence is still being made, and then doesn't read it", async () => {
	isSlow = true;
	await quiet(5);
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	assert.deepEqual([spoken.length, mode.shown.live, mode.shown.over], [1, "thinking", false]);
	heardBy = [];
	await loud(3);
	assert.deepEqual([...new Set(heardBy)], ["sound"]);
	makes!();
	await settle();
	assert.equal(playedOut, undefined, "nothing is read into his words");
	hears("Open a new ticket");
	assert.equal(mode.shown.live, "listening");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, playedOut, spoken.length], [["Open a new ticket"], undefined, 1]);
});

it("stops the making once his words come, and reads after a mere noise", async () => {
	isSlow = true;
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	hears("Stop");
	assert.equal(stopped, 1, "its program ends");
	mode = make();
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await loud(1);
	await quiet(1);
	await loud(1);
	makes!();
	await settle();
	assert.equal(playedOut, undefined);
	await quiet(2);
	assert.notEqual(playedOut, undefined);
	assert.equal(spoken.length, 3, "the first sentence was made once in each");
});

it("stops reading at a typed message, not at his own, and reads the answer to it", async () => {
	mode = make({}, { ...NEW, asked: "1" });
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	await says("And the shop");
	await quiet(PAUSE + CANCEL);
	assert.equal(sent.length, 2);
	tells({ id: 2, partial: undefined, done: ANSWER, busy: false, asked: "1" });
	await quiet(1);
	tells({ id: 2, partial: undefined, done: ANSWER, busy: false, asked: "1 3 4" });
	assert.deepEqual([stopped, mode.shown.live], [0, "speaking"]);
	tells({ id: 5, partial: undefined, done: "Nobody hears this.", busy: false, asked: "1 3 4 6" });
	await quiet(5);
	assert.deepEqual([stopped, playedOut], [1, undefined]);
	tells({ id: 7, partial: undefined, done: "It is typed.", busy: false, asked: "1 3 4 6" });
	await quiet(5);
	assert.equal(spoken.at(-1), "It is typed.");
	assert.ok(!spoken.includes("Nobody hears this."));
});

it("stops reading at a typed message also after one of his own never showed", async () => {
	for (const fails of [false, true]) {
		[sendFails, stopped] = [fails, 0];
		mode = make({}, { ...NEW, asked: "1" });
		await says("Check the build");
		await quiet(PAUSE + CANCEL);
		// Refused, it isn't waited for at all.
		if (!fails) await quiet(SHOWS_MS / PIECE_MS);
		tells({ id: 2, partial: undefined, done: ANSWER, busy: false, asked: "1" });
		await quiet(1);
		assert.deepEqual([stopped, mode.shown.live], [0, "speaking"]);
		tells({ id: 2, partial: undefined, done: ANSWER, busy: false, asked: "1 3" });
		assert.equal(stopped, 1);
	}
});

it("tells that it reads from the first sound to the last, also where the next sentence isn't written yet", async () => {
	const reads = () => mode.shown.reads;
	assert.equal(reads(), false);
	isSlow = true;
	tells({ id: 0, partial: "The build is green. Two jobs", done: undefined, busy: true });
	await quiet(1);
	assert.equal(reads(), false, "it is only being made");
	makes!();
	await settle();
	assert.equal(reads(), true);
	isSlow = false;
	playedOut!();
	await quiet(3);
	assert.deepEqual([mode.shown.live, reads()], ["thinking", true], "more of it is written");
	tells({ id: 2, partial: undefined, done: "The build is green. Two jobs run.", busy: false });
	await quiet(1);
	assert.deepEqual([mode.shown.live, reads()], ["speaking", true]);
	playedOut!();
	await quiet(1);
	assert.equal(reads(), false);
	tells({ id: 2, partial: "The next one. It", done: "The build is green. Two jobs run.", busy: true });
	assert.equal(reads(), false, "the next answer has no sound yet");
});

it("doesn't tell that it reads an answer that isn't his", async () => {
	makesOf = () => null;
	tells({ id: 0, partial: "The build is green. Two jobs", done: undefined, busy: true });
	await quiet(3);
	assert.equal(mode.shown.reads, false);
});

it("listens on once he stops the reading, reads no more of that answer, and reads the next one", async () => {
	tells({ id: 0, partial: "The build is green. Two jobs", done: undefined, busy: true });
	await quiet(1);
	mode.interrupt();
	assert.deepEqual([stopped, mode.shown.reads, ended], [1, false, []]);
	mode.interrupt();
	const partial = "The build is green. Two jobs run. One waits.";
	tells({ id: 0, partial, done: undefined, busy: true });
	await quiet(3);
	assert.equal(mode.shown.reads, false);
	tells({ id: 2, partial: undefined, done: partial, busy: false });
	await quiet(5);
	assert.deepEqual([stopped, spoken], [1, ["The build is green."]]);
	heardBy = [];
	await says("And the shop");
	assert.ok(heardBy.includes("sound"));
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["And the shop"]);
	tells({ id: 4, partial: undefined, done: "The shop is green.", busy: false });
	await quiet(1);
	assert.deepEqual([spoken.at(-1), mode.shown.reads], ["The shop is green.", true]);
});

/** One sentence of it can't be made. */
const failing = (text: string) => {
	if (text.startsWith("Two")) throw new Error("no voice");
	return new Uint8Array(1);
};

it("stops one answer alone: not the next, whose run has begun or which is written already", async () => {
	const shop = "The shop is open. More of it comes. And the end.";
	for (const partial of [undefined, "The shop", "The shop is open. More"]) {
		[spoken, mode] = [[], make()];
		tells({ id: 2, partial: undefined, done: ANSWER, busy: false });
		await quiet(1);
		tells({ id: 2, partial, done: ANSWER, busy: true, newest: 3 });
		await quiet(1);
		mode.interrupt();
		await settle();
		tells({ id: 2, partial: "The shop is open. More of it comes. And", done: ANSWER, busy: true, newest: 3 });
		tells({ id: 4, partial: undefined, done: shop, busy: false });
		for (let sentence = 0; sentence < 4; sentence++) {
			await quiet(5);
			playedOut?.();
		}
		await settle();
		// The first two: the one he heard, and the one made ahead of time.
		assert.deepEqual(spoken.slice(2), ["The shop is open.", "More of it comes.", "And the end."], String(partial));
	}
});

it("reads the answer to a decision card that joined the work, though he stopped the one before it", async () => {
	for (const whileWritten of [true, false]) {
		[spoken, mode] = [[], make()];
		const first = "The build is green. Two jobs run.";
		tells({ id: 0, partial: "The build is green. Two", done: undefined, busy: true });
		await quiet(1);
		if (whileWritten) tells({ id: 0, partial: "The build is green. Two", done: undefined, busy: true, card: 3 });
		else tells({ id: 2, partial: undefined, done: first, busy: true });
		mode.interrupt();
		await settle();
		const heard = spoken.length;
		tells({ id: 2, partial: undefined, done: first, busy: true, card: 3 });
		tells({ id: 2, partial: "The shop is open. More", done: first, busy: true, card: 3 });
		await quiet(5);
		assert.deepEqual(spoken.slice(heard), ["The shop is open."], String(whileWritten));
	}
});

it("makes the next answer's first sentence again that was being made as he stopped", async () => {
	tells({ id: 2, partial: undefined, done: "The build is green.", busy: false });
	tells({ id: 4, partial: undefined, done: "The shop is open.", busy: false });
	await quiet(1);
	assert.deepEqual(spoken, ["The build is green.", "The shop is open."]);
	mode.interrupt();
	await quiet(5);
	assert.deepEqual([spoken.slice(2), mode.shown.reads], [["The shop is open."], true]);
});

it("reads no more of a stopped answer, also once he speaks again while it is written", async () => {
	tells({ id: 0, partial: "The build is green. Two", done: undefined, busy: true, asked: "1" });
	await quiet(1);
	mode.interrupt();
	await quiet(5);
	await says("And the shop");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["And the shop"]);
	const partial = "The build is green. Two jobs run. One waits. And";
	tells({ id: 0, partial, done: undefined, busy: true, asked: "1" });
	tells({ id: 0, partial, done: undefined, busy: true, asked: "1 5" });
	await quiet(3);
	tells({
		id: 6,
		partial: undefined,
		done: "The build is green. Two jobs run. One waits. And so on.",
		busy: true,
		asked: "1 5",
	});
	await quiet(3);
	assert.deepEqual(spoken, ["The build is green."]);
	tells({ id: 8, partial: undefined, done: "The shop is open.", busy: false, asked: "1 5" });
	await quiet(3);
	assert.deepEqual(spoken, ["The build is green.", "The shop is open."]);
});

it("reads no more of an answer he stopped before a tool call, until he says something else", async () => {
	tells({ id: 2, partial: undefined, done: "I look at the build. It takes a while.", busy: true, asked: "1" });
	await quiet(1);
	mode.interrupt();
	tells({ id: 4, partial: undefined, done: "The build is green.", busy: true, asked: "1" });
	await quiet(5);
	assert.equal(spoken.includes("The build is green."), false);
	tells({ id: 4, partial: undefined, done: "The build is green.", busy: true, asked: "1 5" });
	tells({ id: 6, partial: undefined, done: "The shop is open.", busy: false, asked: "1 5" });
	await quiet(5);
	assert.equal(spoken.at(-1), "The shop is open.");
});

it("has nothing to stop once an answer is read, before the next one sounds", async () => {
	tells({ id: 2, partial: undefined, done: "The build is green.", busy: false });
	await quiet(1);
	tells({ id: 2, partial: "The shop", done: "The build is green.", busy: true, newest: 3 });
	assert.equal(mode.shown.reads, true);
	playedOut!();
	await quiet(5);
	assert.equal(mode.shown.reads, false);
	mode.interrupt();
	isSlow = true;
	tells({ id: 2, partial: "The shop is open. More", done: "The build is green.", busy: true, newest: 3 });
	await quiet(1);
	mode.interrupt();
	assert.deepEqual([stopped, mode.shown.reads], [0, false], "it is only being made");
	makes!();
	await settle();
	assert.deepEqual([spoken.at(-1), mode.shown.reads], ["The shop is open.", true]);
});

it("tells once of an answer when the microphone hears the reading between two failures", async () => {
	makesOf = (text) => {
		if (/Two|One/.test(text)) throw new Error("no voice");
		return new Uint8Array(1);
	};
	const seen: number[] = [];
	const see = () => {
		if (seen.at(-1) !== mode.shown.unread) seen.push(mode.shown.unread);
	};
	const done = "The build is green now. Two jobs run. The shop is open today. One waits.";
	tells({ id: 2, partial: undefined, done, busy: false });
	await quiet(1);
	see();
	playedOut!();
	await quiet(1);
	see();
	hears("the build is green");
	see();
	hears("");
	await quiet(4);
	playedOut?.();
	await quiet(3);
	see();
	assert.equal(seen.length, 2, String(seen));
});

it("says that a sentence couldn't be read, reads the others, and forgets it as he goes on", async () => {
	makesOf = failing;
	await quiet(5);
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	assert.equal(mode.shown.unread, 0);
	playedOut!();
	await settle();
	assert.deepEqual([mode.shown.unread > 0, mode.shown.live], [true, "speaking"]);
	assert.match(spoken.at(-1)!, /^One question/);
	playedOut!();
	await quiet(5);
	assert.equal(mode.shown.unread > 0, true);
	await says("Read it again");
	assert.equal(mode.shown.unread, 0);
});

it("tells it once for each answer, however many of its sentences fail", async () => {
	makesOf = () => {
		throw new Error("no voice");
	};
	const told: number[] = [];
	const tellsOne = async (news: Parameters<typeof tells>[0]) => {
		tells(news);
		await quiet(3);
		told.push(mode.shown.unread);
	};
	await tellsOne({ id: 0, partial: "The build is green. Two jobs run. One", done: undefined, busy: true });
	await tellsOne({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await tellsOne({ id: 3, partial: undefined, done: "The shop is green. It is open.", busy: false });
	await tellsOne({ id: 3, partial: "This one is given up. So", done: "The shop is green. It is open.", busy: true });
	await tellsOne({ id: 3, partial: undefined, done: "The shop is green. It is open.", busy: false, asked: "4" });
	await tellsOne({ id: 5, partial: undefined, done: "This one is whole. It is short.", busy: false, asked: "4" });
	const [first, whole, second, third, , fourth] = told;
	assert.ok(first! > 0);
	assert.equal(whole, first, "the same answer");
	assert.equal(new Set([first, second, third, fourth]).size, 4, String(told));
});

it("says that the page couldn't play a sentence, and plays the next one", async () => {
	playFails = true;
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(3);
	assert.deepEqual([spoken.length, mode.shown.unread > 0], [3, true]);
});

it("says nothing of what isn't his, nor of what was stopped before it failed", async () => {
	makesOf = () => null;
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(3);
	assert.deepEqual([spoken.length, mode.shown.unread], [3, 0]);
	const stops = [
		() => mode.interrupt(),
		() => hears("Stop"),
		() => tells({ id: 1, partial: undefined, done: ANSWER, busy: false, asked: "9" }),
		() => mode.drop(),
		() => mode.end(),
	];
	for (const stop of stops) {
		[isSlow, playFails] = [true, false];
		makesOf = () => {
			throw new Error("stopped");
		};
		mode = make();
		tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
		await quiet(1);
		stop();
		makes!();
		await settle();
		// Before he hears it there is no button to stop it with.
		assert.equal(mode.shown.unread > 0, stop === stops[0], `${stop}, being made`);
		[isSlow, playFails, makesOf] = [false, "stopped", undefined];
		mode = make();
		tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
		await quiet(1);
		stop();
		await settle();
		assert.equal(mode.shown.unread, 0, `${stop}, playing`);
	}
});

it("tells beside what is in the message box what wasn't read", async () => {
	sendFails = true;
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	makesOf = failing;
	tells({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	playedOut!();
	await settle();
	assert.deepEqual([mode.shown.note, mode.shown.unread > 0], ["notSent", true]);
});

it("looks each sentence up by its own answer when a report comes, while it is written and as it is finished", async () => {
	const [asked, one, two, three] = ["1", "Two jobs run.", "The other one waits.", "Nothing is red."];
	mode = make({}, { ...NEW, asked });
	tells({ id: 0, partial: `${one} The`, done: undefined, busy: true, newest: 1, asked });
	await quiet(1);
	tells({ id: 0, partial: `${one} ${two} No`, done: undefined, busy: true, newest: 2, asked });
	tells({ id: 3, partial: undefined, done: `${one} ${two} ${three}`, busy: true, newest: 4, asked });
	// The page may show the finished answer once more as one being written.
	tells({ id: 3, partial: `${one} ${two}`, done: `${one} ${two} ${three}`, busy: true, newest: 4, asked });
	tells({
		id: 3,
		partial: "The report is in. It",
		done: `${one} ${two} ${three}`,
		busy: true,
		newest: 4,
		asked,
	});
	for (let sentence = 0; sentence < 4; sentence++) {
		playedOut?.();
		await quiet(1);
	}
	assert.deepEqual(spoken, [one, two, three, "The report is in."]);
	assert.deepEqual(entries, [1, 1, 3, 4]);
	assert.equal(stopped, 0);
});

it("looks what is written after a typed message up by that message", async () => {
	mode = make({}, { ...NEW, asked: "1" });
	tells({ id: 0, partial: "Two jobs run. The", done: undefined, busy: true, newest: 1, asked: "1" });
	await quiet(1);
	const partial = "Two jobs run. The other one waits. No";
	tells({ id: 0, partial, done: undefined, busy: true, newest: 5, asked: "1 5" });
	await quiet(5);
	assert.deepEqual([stopped, entries], [1, [1, 5]]);
});
