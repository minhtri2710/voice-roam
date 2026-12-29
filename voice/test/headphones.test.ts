// The echo canceller of Talk live, by what the sound comes out of. The browser is a stand-in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isWorn, type Output } from "../headphones.ts";
import { liveSound } from "../live-sound.ts";

const out = (label: string, deviceId = "default"): Output => ({ kind: "audiooutput", deviceId, label });
const [WORN, SPEAKER, NAMELESS] = [out("Default - AirPods Pro"), out("Default - MacBook Pro Speakers"), out("")];

it("knows headphones by the name of the output that is used", () => {
	assert.equal(isWorn([WORN]), true);
	assert.equal(isWorn([out("Tai nghe của Lan")]), true);
	assert.equal(isWorn([SPEAKER, out("AirPods Pro", "a")]), false, "there, but not used");
	assert.equal(isWorn([{ kind: "audioinput", deviceId: "default", label: "AirPods Pro" }, SPEAKER]), false);
	for (const unknown of [[], [NAMELESS]]) assert.equal(isWorn(unknown), false);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

it("opens the microphone without the canceller for headphones, and anew when they come or go", async (test) => {
	let outputs = [NAMELESS];
	let rooms = 0;
	let refuses = false;
	const opened: { cancels: boolean; live: boolean }[] = [];
	class Devices extends EventTarget {
		enumerateDevices = async () => outputs;
		getUserMedia = async ({ audio }: { audio: { echoCancellation: boolean } }) => {
			if (refuses) throw new Error("busy");
			const one = { cancels: audio.echoCancellation, live: true };
			opened.push(one);
			const track = Object.assign(new EventTarget(), {
				stop: () => {
					one.live = false;
				},
			});
			return { getTracks: () => [track] };
		};
	}
	const devices = new Devices();
	const node = () => ({ connect: () => {}, disconnect: () => {}, fftSize: 0 });
	class Context {
		sampleRate = 48_000;
		resume = async () => {};
		close = async () => {};
		createAnalyser = node;
		createScriptProcessor = node;
		createMediaStreamSource = node;
	}
	const had = ["navigator", "AudioContext"].map(
		(name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
	);
	test.after(() => {
		for (const [name, was] of had)
			if (was === undefined) delete (globalThis as Record<string, unknown>)[name];
			else Object.defineProperty(globalThis, name, was);
	});
	Object.defineProperty(globalThis, "navigator", { value: { mediaDevices: devices }, configurable: true });
	Object.defineProperty(globalThis, "AudioContext", { value: Context, configurable: true });
	const change = async (next: Output) => {
		outputs = [next];
		devices.dispatchEvent(new Event("devicechange"));
		await settle();
	};
	const now = () => opened.filter(({ live }) => live).map(({ cancels }) => cancels);

	const sound = liveSound();
	const opening = sound.open(
		() => {},
		() => assert.fail("not lost"),
		() => void rooms++,
	);
	await opening;
	await settle();
	assert.deepEqual([now(), rooms], [[true], 0], "unknown: with it");
	await change(WORN);
	assert.deepEqual([now(), rooms], [[false], 1], "one microphone, without it");
	await change(WORN);
	assert.deepEqual([opened.length, rooms], [2, 1], "nothing new");
	await change(SPEAKER);
	assert.deepEqual([now(), rooms], [[true], 2]);
	refuses = true;
	await change(WORN);
	assert.deepEqual(now(), [true], "the old one stays");
	refuses = false;
	sound.close();
	await change(WORN);
	assert.deepEqual([now(), opened.length], [[], 3], "nothing opens after the end");
});
