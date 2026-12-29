// VieNeu on a real server: who may change it, that it reads Vietnamese answers, and that macOS reads when it can't.
// The program is a stand-in, nothing is fetched.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, rm, writeFile } from "node:fs/promises";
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
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { Voice } from "../../voice/contract.ts";
import { VieneuVoice } from "../contract.ts";
import { putVieneu, silence } from "./stand-in.node.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HERE = process.platform === "win32" ? { skip: "the stand-in is a shell script" } : {};
const MAC = process.platform === "darwin" ? {} : { skip: "needs macOS" };

let t: TestServer;
let owner: PagePerson;
let session: SessionId;
let home: string;
const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const script = Array.from({ length: 4 }, () => "Bản dựng đã xong.");
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	session = await t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const args = { workspace: pi, name: "Goat", input: { model }, by: { kind: "person", person: owner.person } };
		return sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args as never, ctx)).workspace,
		);
	}, context);
	await set({ speak: true, language: "vi", answers: "every" });
	home = await putVieneu((await t.host.registry(ServerRuntime, context)).value.cacheDir);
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
/** What is read of the model's next answer. */
async function read() {
	const after = await t.host.root(async (ctx) => {
		const control = await ctx.get(SessionControl, { session });
		const had = (await control.answer({}, ctx)).answers.at(-1)?.at ?? 0;
		const author = { kind: "plugin", plugin: "beowulf.voice", name: "Voice" } as never;
		await control.send({ text: "Xong chưa?", author, requestId: `sent-${++sent}` }, ctx);
		for (let tries = 0; tries < 400; tries++) {
			const at = (await control.answer({}, ctx)).answers.at(-1)?.at ?? 0;
			if (at > had) return (at - 1) as EpochMs;
			await sleep(50);
		}
		throw new Error("no answer");
	}, context);
	return asPerson(owner, async (ctx) => (await ctx.get(Voice, {})).speak({ session, after }, ctx));
}

it("lets only an Admin of this Pi fetch, remove, choose and hear a sample", HERE, async () => {
	const viewer = await person(t, { name: "Vic", in: [session as never], role: "viewer" }, context);
	await asPerson(viewer, async (ctx) => {
		const one = await ctx.get(VieneuVoice, {});
		assert.equal((await one.mine({}, ctx)).mayChange, false);
		for (const call of [
			() => one.fetch({}, ctx),
			() => one.remove({}, ctx),
			() => one.choose({ on: true }, ctx),
			() => one.setSpeaker({ speaker: "mai_anh" }, ctx),
			() => one.sample({ speaker: "mai_anh" }, ctx),
		])
			await assert.rejects(call(), /only an Admin/);
	});
	assert.ok(existsSync(home), "nothing was removed");
});

it("tells no path when the list of speakers fails, and starts nothing for who may not choose", HERE, async () => {
	const viewer = await person(t, { name: "Val", in: [session as never], role: "viewer" }, context);
	await writeFile(join(home, "mode"), "fail");
	try {
		await asPerson(owner, async (ctx) => {
			const one = await ctx.get(VieneuVoice, {});
			for (const call of [
				() => one.speakers({}, ctx),
				() => one.setSpeaker({ speaker: "mai_anh" }, ctx),
				() => one.sample({ speaker: "mai_anh" }, ctx),
			])
				await assert.rejects(call(), (error: Error) => {
					assert.match(error.message, /no list of speakers/);
					assert.doesNotMatch(error.message, /\//);
					return true;
				});
		});
		// It would fail here too if the program were started.
		assert.deepEqual(await asPerson(viewer, async (ctx) => (await ctx.get(VieneuVoice, {})).speakers({}, ctx)), []);
	} finally {
		await rm(join(home, "mode"));
	}
});

it("speaks a sample of a speaker it has, and refuses any other", HERE, async () => {
	await asPerson(owner, async (ctx) => {
		const one = await ctx.get(VieneuVoice, {});
		assert.deepEqual(Buffer.from(await one.sample({ speaker: "mai_anh" }, ctx)), silence());
		await assert.rejects(one.sample({ speaker: "--auto-download" }, ctx), /no such speaker/);
		await assert.rejects(one.setSpeaker({ speaker: "nobody" }, ctx), /no such speaker/);
	});
});

it("reads Vietnamese answers once it is chosen, by the chosen speaker", HERE, async () => {
	await asPerson(owner, async (ctx) => {
		const one = await ctx.get(VieneuVoice, {});
		await one.setSpeaker({ speaker: "ngoc_tran" }, ctx);
		await one.choose({ on: true }, ctx);
		assert.equal((await (await ctx.get(Voice, {})).check({ session }, ctx)).speak, "ready");
	});
	const made = await read();
	assert.deepEqual([Buffer.from(made!.sound), made!.instead], [silence(), false]);
});

it("lets macOS read when it fails, and says so; English is macOS's anyway", MAC, async () => {
	const isMacos = (sound: Uint8Array) => new TextDecoder("latin1").decode(sound.subarray(4, 8)) === "ftyp";
	await writeFile(join(home, "mode"), "fail");
	try {
		const failed = await read();
		assert.deepEqual([isMacos(failed!.sound), failed!.instead], [true, true]);
	} finally {
		await rm(join(home, "mode"));
	}
	await set({ language: "en" });
	try {
		const english = await read();
		assert.deepEqual([isMacos(english!.sound), english!.instead], [true, false]);
	} finally {
		await set({ language: "vi" });
	}
});

const NO_ROOT = process.getuid?.() === 0 ? { skip: "root may delete anything" } : HERE;
it("answers a removal that fails halfway without an error of its own, and says what is left", NO_ROOT, async () => {
	await chmod(home, 0o500);
	try {
		await asPerson(owner, async (ctx) => {
			const one = await ctx.get(VieneuVoice, {});
			assert.equal(await one.remove({}, ctx), null);
			const files = await until(one.files, (now) => now?.failure === "left", within("the failure", ctx));
			assert.deepEqual(files, { state: "absent", failure: "left", left: true, progress: null });
		});
	} finally {
		await chmod(home, 0o700);
	}
});

it("is off again once it is removed", HERE, async () => {
	await asPerson(owner, async (ctx) => {
		const one = await ctx.get(VieneuVoice, {});
		await one.remove({}, ctx);
		assert.equal(existsSync(home), false);
		assert.equal(await until(one.on, (on) => !on, within("off", ctx)), false);
		assert.deepEqual(await one.speakers({}, ctx), []);
		await assert.rejects(one.choose({ on: true }, ctx), /isn't here/);
	});
});
