// Who may dictate, who may hear, and which answers are read aloud, all on the server.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type Settings, SettingsKind } from "../../contract.ts";
import { prepare } from "../../test/helpers.ts";
import { Voice } from "../contract.ts";
import { LiveVoice } from "../live-contract.ts";
import { RATE, wavOf } from "../wav.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? {} : { skip: "needs macOS" };
const SAID = "Please check the build of the shop.";
const SILENCE = wavOf(new Float32Array(RATE));

let t: TestServer;
let owner: PagePerson;
let session: SessionId;

const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	await prepare(t);
	owner = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const script = Array.from({ length: 16 }, (_none, at) => `Answer number ${at}.`);
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	session = await t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const args = { workspace: pi, name: "Goat", input: { model }, by: { kind: "person", person: owner.person } };
		return sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args as never, ctx)).workspace,
		);
	}, context);
});
after(() => t?.close(context));

async function set(next: Partial<Settings>) {
	const [workspace, thing] = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		return [
			await (await ctx.get(Things, {})).pi({}, ctx),
			(await until(one.thing, (id) => id !== "", within("the settings", ctx))) as never,
		] as const;
	}, context);
	await asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "edit")!.set(next, ctx),
	);
}

let sent = 0;
/** The model's answer to a message of `who`: the time just before it. */
const answerTo = (who: PagePerson, text: string): Promise<EpochMs> =>
	t.host.root(async (ctx) => {
		const control = await ctx.get(SessionControl, { session });
		const had = (await control.answer({}, ctx)).answers.at(-1)?.at ?? 0;
		const author = { kind: "person", person: who.person, name: "Somebody" } as const;
		await control.send({ text, author, requestId: `sent-${++sent}` }, ctx);
		for (let tries = 0; tries < 400; tries++) {
			const at = (await control.answer({}, ctx)).answers.at(-1)?.at ?? 0;
			if (at > had) return (at - 1) as EpochMs;
			await sleep(50);
		}
		throw new Error("no answer");
	}, context);
const isRead = (who: PagePerson, after: EpochMs) =>
	asPerson(who, async (ctx) => (await (await ctx.get(Voice, {})).speak({ session, after }, ctx)) !== null);

async function recording(): Promise<Float32Array> {
	const file = join(t.home, "said.wav");
	const args = ["-v", "Samantha", "-o", file, `--data-format=LEI16@${RATE}`, "--", SAID];
	// macOS's `say` now and then never ends; here it only makes the recording.
	for (let tries = 1; ; tries++)
		try {
			execFileSync("/usr/bin/say", args, { timeout: 10_000, killSignal: "SIGKILL" });
			break;
		} catch (error) {
			if ((error as { code?: string }).code !== "ETIMEDOUT" || tries === 5) throw error;
		}
	const wav = await readFile(file);
	const pcm = wav.subarray(wav.indexOf("data") + 8);
	return Float32Array.from({ length: pcm.length >> 1 }, (_none, at) => pcm.readInt16LE(at * 2) / 0x8000);
}

it("lets who may only read hear, but neither dictate nor talk live", async () => {
	await set({ listen: true, speak: true, language: "en", answers: "every" });
	const viewer = await person(t, { name: "Vic", in: [session as never], role: "viewer" }, context);
	await asPerson(viewer, async (ctx) => {
		const voice = await ctx.get(Voice, {});
		assert.equal((await voice.check({ session }, ctx)).maySend, false);
		await assert.rejects(voice.transcribe({ session, audio: SILENCE }, ctx), /may not send/);
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		await assert.rejects(live.begin({ names: [] }, ctx), /no such session/);
	});
	await asPerson(owner, async (ctx) =>
		assert.equal((await (await ctx.get(Voice, {})).check({ session }, ctx)).maySend, true),
	);
	if (process.platform === "darwin") assert.equal(await isRead(viewer, await answerTo(owner, "Hello")), true);
});

it("reads no answer to a typed message, unless every answer is chosen", MAC, async () => {
	await set({ listen: true, speak: true, language: "en", answers: "spoken" });
	const typed = await answerTo(owner, "How is it going?");
	assert.equal(await isRead(owner, typed), false);
	await set({ answers: "every" });
	assert.equal(await isRead(owner, typed), true);
});

it("reads the answer to what the reader dictated, also corrected, and nobody else's", MAC, async (test) => {
	await set({ listen: true, speak: true, language: "en", answers: "spoken" });
	const other = await person(t, { name: "Uma", in: [session as never], role: "participant" }, context);
	const dictate = async (who: PagePerson, audio: Uint8Array) =>
		asPerson(who, async (ctx) => (await (await ctx.get(Voice, {})).transcribe({ session, audio }, ctx)).text);
	const { listen } = await asPerson(owner, async (ctx) => (await ctx.get(Voice, {})).check({ session }, ctx));
	if (listen !== "ready") return test.skip(`no English here: ${listen}`);
	const audio = wavOf(await recording());

	const text = await dictate(owner, audio);
	const spoken = await answerTo(owner, text);
	assert.equal(await isRead(owner, spoken), true);
	assert.equal(await isRead(owner, spoken), true, "asked again");
	assert.equal(await isRead(other, spoken), false, "she didn't say it");
	assert.equal(await isRead(owner, await answerTo(owner, text)), false, "typed again, it was said once");

	await dictate(owner, audio);
	await answerTo(owner, text);
	assert.equal(await isRead(owner, await answerTo(owner, text)), false, "the first used it up, though nobody asked");

	await dictate(owner, audio);
	assert.equal(await isRead(owner, await answerTo(owner, "Quillon, check the build of the big shop, today")), true);

	await dictate(owner, audio);
	assert.equal(await isRead(owner, await answerTo(owner, "Something else entirely")), false, "dropped, then typed");
	assert.equal(await isRead(owner, await answerTo(other, text)), false, "she typed what he had said");
});

it("speaks in the live mode only what follows a spoken message, unless every answer is chosen", MAC, async (test) => {
	await set({ listen: true, speak: true, language: "en", answers: "spoken" });
	const sound = await recording();
	await asPerson(owner, async (ctx) => {
		const voice = await ctx.get(Voice, {});
		const { listen } = await voice.check({ session }, ctx);
		if (listen !== "ready") return test.skip(`no English here: ${listen}`);
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		await live.begin({ names: [] }, ctx);
		const conversation = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }), "read")!;
		const says = async () => {
			const { items } = await conversation.entries({ limit: 1 }, ctx);
			const entry = Number((items[0] as { id: number }).id);
			return (await live.say({ text: "The build is green.", entry }, ctx)) !== null;
		};
		await answerTo(owner, "Typed while the microphone is on");
		assert.equal(await says(), false);
		await set({ answers: "every" });
		assert.equal(await says(), true);
		await set({ answers: "spoken" });
		const pcm = new Uint8Array(Int16Array.from(sound, (one) => one * 0x7fff).buffer);
		for (let at = 0; at < pcm.length; at += 3_200) await live.hear({ audio: pcm.slice(at, at + 3_200) }, ctx);
		const { text } = await live.close({}, ctx);
		assert.match(text, /build/i);
		await answerTo(owner, text);
		assert.equal(await says(), true);
		await live.end(ctx);
	});
});
