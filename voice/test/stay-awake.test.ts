// Talk live keeps the screen on, so that the phone's own lock doesn't end it. The browser is a stand-in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { liveSound } from "../live-sound.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const nothing = () => {};

/** A browser; `locks`: how it answers a wish to stay awake, `held`: how many it holds now. */
function browser(test: { after: (done: () => void) => void }, locks?: () => Promise<void>, refuses = false) {
	const count = { asked: 0, held: 0 };
	const track = Object.assign(new EventTarget(), { stop: nothing });
	const mediaDevices = Object.assign(new EventTarget(), {
		enumerateDevices: async () => [],
		getUserMedia: async () => {
			if (refuses) throw new DOMException("no", "NotAllowedError");
			return { getTracks: () => [track] };
		},
	});
	const request = async () => {
		count.asked++;
		await locks?.();
		count.held++;
		return { release: async () => void count.held-- };
	};
	const node = () => ({ connect: nothing, disconnect: nothing, fftSize: 0 });
	class Context {
		sampleRate = 48_000;
		resume = async () => {};
		close = async () => {};
		createAnalyser = node;
		createScriptProcessor = node;
		createMediaStreamSource = node;
	}
	const navigator = { mediaDevices, ...(locks && { wakeLock: { request } }) };
	for (const [name, value] of Object.entries({ navigator, AudioContext: Context })) {
		const was = Object.getOwnPropertyDescriptor(globalThis, name);
		Object.defineProperty(globalThis, name, { value, configurable: true });
		test.after(() => {
			if (was === undefined) delete (globalThis as Record<string, unknown>)[name];
			else Object.defineProperty(globalThis, name, was);
		});
	}
	return count;
}
const open = (sound: ReturnType<typeof liveSound>) => sound.open(nothing, nothing, nothing);

it("keeps the screen on from the open microphone to the end", async (test) => {
	const count = browser(test, async () => {});
	const sound = liveSound();
	assert.equal(count.asked, 0);
	await open(sound);
	await settle();
	assert.deepEqual(count, { asked: 1, held: 1 });
	sound.close();
	await settle();
	assert.deepEqual(count, { asked: 1, held: 0 });
});

it("lets go of a screen that is given only after the end", async (test) => {
	let give = nothing;
	const count = browser(
		test,
		() =>
			new Promise((resolve) => {
				give = resolve;
			}),
	);
	const sound = liveSound();
	await open(sound);
	sound.close();
	give();
	await settle();
	assert.deepEqual(count, { asked: 1, held: 0 });
});

it("talks on where the browser can't or won't, and asks for nothing without a microphone", async (test) => {
	browser(test);
	await open(liveSound());
	browser(test, async () => {
		throw new Error("low battery");
	});
	await open(liveSound());
	await settle();
	const count = browser(test, async () => {}, true);
	await assert.rejects(open(liveSound()));
	assert.equal(count.asked, 0);
});
