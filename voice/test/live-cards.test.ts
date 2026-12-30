// A decision card answered in a talk arrives as the person's ordinary message, and the reading goes on over it.
import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { ASK_MS, Cards } from "../live-cards.ts";
import { type Answer, LiveMode } from "../live-mode.ts";

const FIRST = "Two jobs run. A card asks you about the cart.";
const NEXT = "The cart is kept.";

let cards: Cards;
let asked: (readonly number[])[];
/** What the server says of the messages it is asked about. */
let says: (entries: readonly number[]) => Promise<readonly number[]>;
let spoken: string[];
let stopped: number;
let playedOut: (() => void) | undefined;
let news: (now: Partial<Answer>) => void;

const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};
const readOut = async () => {
	for (let sentence = 0; sentence < 10; sentence++) {
		playedOut?.();
		await settle();
	}
};
beforeEach(() => {
	[asked, spoken, stopped, playedOut] = [[], [], 0, undefined];
	says = async () => [];
	const nothing = async () => {
		throw new Error("not in this test");
	};
	const mode = new LiveMode(
		{
			hear: () => {},
			close: nothing,
			hex: nothing,
			say: async (text) => {
				spoken.push(text);
				return new Uint8Array(1);
			},
			play: () =>
				new Promise<void>((resolve) => {
					playedOut = () => {
						playedOut = undefined;
						resolve();
					};
				}),
			playing: () => 0,
			quiet: () => {
				stopped++;
				playedOut?.();
			},
			send: nothing,
			box: () => {},
			changed: () => {},
			ended: () => {},
		},
		{ language: "en", speaks: true, hex: false },
	);
	cards = new Cards(
		(entries) => {
			asked.push(entries);
			return says(entries);
		},
		(answer) => mode.answer(answer),
	);
	let now: Answer = { id: 0, partial: undefined, done: undefined, busy: false, newest: 1, asked: "1" };
	news = (more) => {
		now = { ...now, ...more };
		cards.news(now);
	};
	news({});
});

it("reads on over a card he answered, and reads the next answer", async () => {
	news({ id: 2, done: FIRST, newest: 2 });
	await settle();
	says = async (entries) => entries.filter((entry) => entry === 3);
	news({ asked: "1 3", newest: 3, busy: true });
	await settle();
	await readOut();
	news({ id: 4, done: NEXT, newest: 4, busy: false });
	await settle();
	await readOut();
	assert.deepEqual([stopped, spoken], [0, ["Two jobs run.", "A card asks you about the cart.", NEXT]]);
	assert.deepEqual(asked, [[3]], "each message once, and none from before the talk");
});

it("asks nothing about a card he answered before the talk, so the server never counts it as spoken", async () => {
	says = async (entries) => entries;
	news({ id: 0, done: undefined, newest: 1, asked: "1", busy: true });
	await settle();
	news({ id: 2, done: NEXT, newest: 2, busy: false });
	await settle();
	await readOut();
	assert.deepEqual([asked, stopped, spoken], [[], 0, [NEXT]]);
});

it("still stops at a typed message, also right after a card, and holds the answer to it back until then", async () => {
	const answers = Promise.withResolvers<readonly number[]>();
	says = () => answers.promise;
	news({ id: 2, done: FIRST, newest: 2 });
	await settle();
	news({ asked: "1 3 4", newest: 4 });
	news({ id: 5, done: NEXT, newest: 5 });
	await settle();
	assert.deepEqual([stopped, spoken.includes(NEXT)], [0, false]);
	answers.resolve([3]);
	await settle();
	await readOut();
	assert.deepEqual([stopped, spoken.at(-1)], [1, NEXT]);
	assert.deepEqual(asked, [[3, 4]]);
});

it("takes a message for a typed one when the server can't tell, or not in time", async (test) => {
	says = async () => {
		throw new Error("no");
	};
	news({ id: 2, done: FIRST, newest: 2 });
	await settle();
	news({ asked: "1 3", newest: 3 });
	await settle();
	assert.equal(stopped, 1);
	test.mock.timers.enable({ apis: ["setTimeout"] });
	says = () => new Promise(() => {});
	news({ id: 4, done: NEXT, newest: 4 });
	await settle();
	news({ asked: "1 3 5", newest: 5 });
	await settle();
	assert.equal(stopped, 1);
	test.mock.timers.tick(ASK_MS);
	await settle();
	assert.equal(stopped, 2);
});
