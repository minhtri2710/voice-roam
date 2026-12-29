// What is stopped before the browser has decoded it is never played. The browser is a stand-in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { liveSound } from "../live-sound.ts";

it("plays nothing that was stopped, or ended, while it was decoded", async (test) => {
	let started = 0;
	let decoded: (() => void) | undefined;
	class Context {
		sampleRate = 48_000;
		resume = async () => {};
		close = async () => {};
		createAnalyser = () => ({ connect: () => {}, fftSize: 0 });
		decodeAudioData = () =>
			new Promise<object>((resolve) => {
				decoded = () => resolve({});
			});
		createBufferSource = () => ({
			connect: () => {},
			addEventListener: () => {},
			stop: () => {},
			start: () => void started++,
		});
	}
	const was = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
	test.after(() => {
		if (was === undefined) delete (globalThis as Record<string, unknown>).AudioContext;
		else Object.defineProperty(globalThis, "AudioContext", was);
	});
	Object.defineProperty(globalThis, "AudioContext", { value: Context, configurable: true });
	const sound = liveSound();
	for (const stop of [sound.quiet, sound.close]) {
		const played = sound.play(new Uint8Array(1));
		stop();
		decoded!();
		await played;
		assert.equal(started, 0);
	}
	const other = liveSound();
	void other.play(new Uint8Array(1));
	decoded!();
	await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal(started, 1, "else it is");
	other.close();
});
