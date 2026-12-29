// The Vietnamese voice in the settings, on a page of a real browser with a real server. The program is a stand-in, playing is
// only noted, and the call that would fetch never reaches the server. To run it:
// node --import ./test/register.mjs --test vieneu/test/settings.test.tsx
import assert from "node:assert/strict";
import { it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { VieneuVoice } from "../contract.ts";
import { STILL_MS, VieneuRows } from "../settings.tsx";
import { hangUpHere, putHere, talkHere } from "./stand-in.node.ts";

const said = () => document.body.textContent ?? "";

it("names source, size, licence and the dispute before an Admin fetches, and shows why it failed", async () => {
	const on = await componentPage({ as: "owner" });
	// Before anything else: a press must not reach the network.
	on.calls.refuse(VieneuVoice, "fetch", invalid("args", "voice: not in a test"));
	on.render(<VieneuRows />);
	const get = await on.screen.findByRole("button", { name: /^Get VieNeu/ });
	await on.loaded();
	assert.match(said(), /Fetches 26\d MB.*GitHub.*Hugging Face.*Apache-2\.0.*disputed/);
	assert.equal(on.calls.log.filter(({ method }) => method === "fetch").length, 0);
	await on.user.click(get);
	await waitFor(() => assert.match(said(), /not in a test/));
});

it("offers nothing to press to who is no Admin", async () => {
	const on = await componentPage({ as: "editor" });
	on.render(<VieneuRows />);
	await on.screen.findByText(/^An Admin of this Pi can get VieNeu here/);
	await on.loaded();
	assert.equal(on.screen.queryAllByRole("button").length, 0);
});

it("chooses voice and speaker, says nothing of Linh in Talk live, and makes a sample once", async () => {
	const on = await componentPage({ as: "owner" });
	await putHere();
	const played: string[] = [];
	HTMLMediaElement.prototype.play = async function (this: HTMLMediaElement) {
		played.push(this.src);
	};
	on.render(<VieneuRows />);
	await on.user.click(await on.screen.findByRole("button", { name: /^Vietnamese voice/ }));
	await on.user.click(await on.screen.findByText("VieNeu", { exact: true }));
	const speaker = await on.screen.findByRole("button", { name: /^Speaker.*Hải Đăng/ });
	assert.doesNotMatch(said(), /Talk live/);
	await on.user.click(speaker);
	await on.user.click(await on.screen.findByText("Ngọc Trân (female, central)"));
	await on.screen.findByRole("button", { name: /^Speaker.*Ngọc Trân/ });
	await on.loaded();
	for (const times of [1, 2]) {
		await on.user.click(await on.screen.findByRole("button", { name: "Hear a sample" }));
		await waitFor(() => assert.equal(played.length, times));
	}
	assert.equal(played[0], played[1]);
	const samples = on.calls.log.filter(({ method }) => method === "sample");
	assert.deepEqual(
		samples.map(({ args }) => args[0]),
		[{ speaker: "ngoc_tran" }],
	);
});

it("takes a choice while the list of speakers is still to come", async () => {
	const on = await componentPage({ as: "owner" });
	await putHere();
	const list = on.calls.hold(VieneuVoice, "speakers");
	on.render(<VieneuRows />);
	await on.user.click(await on.screen.findByRole("button", { name: /^Vietnamese voice/ }));
	await list.made;
	await on.user.click(await on.screen.findByText("VieNeu", { exact: true }));
	await on.screen.findByRole("button", { name: /^Vietnamese voice.*VieNeu/ });
	assert.equal(on.calls.log.filter(({ method }) => method === "choose").length, 1);
	list.release();
	await on.screen.findByRole("button", { name: /^Speaker/ });
});

it("takes no press on any of its rows just after one that moves them", async () => {
	const on = await componentPage({ as: "owner" });
	await putHere();
	// Also if the rows took it too early: it never reaches the network.
	on.calls.refuse(VieneuVoice, "fetch", invalid("args", "voice: not in a test"));
	const made = (method: string) => on.calls.log.filter((call) => call.method === method).length;
	on.render(<VieneuRows />);
	const remove = await on.screen.findByRole("button", { name: /^Remove VieNeu/ });
	const sample = await on.screen.findByRole("button", { name: "Hear a sample" });
	const voice = await on.screen.findByRole("button", { name: /^Vietnamese voice/ });
	await on.loaded();
	// In one go, so that no slow machine lets the time pass between them.
	remove.click();
	sample.click();
	for (const type of ["pointerdown", "mousedown", "click"])
		voice.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0 }));
	assert.equal(on.screen.queryByRole("menu"), null);
	const get = await on.screen.findByRole("button", { name: /^Get VieNeu/ });
	await on.loaded();
	assert.deepEqual([made("remove"), made("sample"), made("fetch")], [1, 0, 0]);
	await new Promise((done) => setTimeout(done, STILL_MS));
	await on.user.click(get);
	await waitFor(() => assert.match(said(), /not in a test/));
	assert.equal(made("fetch"), 1);
});

it(
	"ends a sample that plays when a talk begins elsewhere, and has none until its end",
	{ timeout: 90_000 },
	async () => {
		const on = await componentPage({ as: "owner" });
		await putHere();
		let playing = 0;
		HTMLMediaElement.prototype.play = async () => void playing++;
		HTMLMediaElement.prototype.pause = () => void playing--;
		on.render(<VieneuRows />);
		await on.user.click(await on.screen.findByRole("button", { name: "Hear a sample" }));
		await waitFor(() => assert.equal(playing, 1));
		await talkHere();
		const off = await on.screen.findByRole<HTMLButtonElement>("button", { name: "No sample while you talk live" });
		assert.deepEqual([playing, off.disabled], [0, true]);
		await hangUpHere();
		await on.screen.findByRole("button", { name: "Hear a sample" });
		assert.equal(playing, 0, "it doesn't go on by itself");
	},
);
