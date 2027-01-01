// VieNeu in the live mode, on a real server with a stand-in program: it reads, every end ends it, and Linh stands in.
// Needs macOS with its model for Vietnamese speech. Nothing sounds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	type PagePerson,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type Settings, SettingsKind } from "../../contract.ts";
import { prepare } from "../../test/helpers.ts";
import { VieneuVoice } from "../../vieneu/contract.ts";
import { putVieneu, silence } from "../../vieneu/test/stand-in.node.ts";
import { LiveVoice } from "../live-contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? { timeout: 90_000 } : { skip: "needs macOS" };
const TEXT = "Bản dựng đã xong.";

let t: TestServer;
let owner: PagePerson;
let session: SessionId;
let home: string;
const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(owner, context)).root(act, context);
const tab = (ctx: Call, name: string) => ctx.get(LiveVoice, { session, tab: name });
/** The stand-in while it is slow. */
const running = () =>
	execFileSync("/bin/ps", ["-axo", "ppid=,command="], { encoding: "utf8" })
		.split("\n")
		.filter((line) => Number(line.trim().split(/\s+/)[0]) === process.pid && /sleep 60$/.test(line)).length;
async function runs(count: number, what: string): Promise<void> {
	for (let tries = 0; running() !== count && tries < 60; tries++) await sleep(50);
	assert.equal(running(), count, what);
}
const mode = (now: "slow" | "fail" | undefined) =>
	now === undefined ? rm(join(home, "mode"), { force: true }) : writeFile(join(home, "mode"), now);
const isVieneu = (sound: Uint8Array | null) => sound !== null && Buffer.from(sound).equals(silence());

async function set(next: Partial<Settings>) {
	const [workspace, thing] = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		return [
			await (await ctx.get(Things, {})).pi({}, ctx),
			(await until(one.thing, (id) => id !== "", within("the settings", ctx))) as never,
		] as const;
	}, context);
	await asOwner(async (ctx) =>
		withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "edit")!.set(next, ctx),
	);
}

/** A copy of Voice that looks for a voice no Mac has, in place of Linh. */
async function putMute(folder: string): Promise<void> {
	await cp(ROOT, folder, {
		recursive: true,
		filter: (file) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(file.slice(ROOT.length)),
	});
	await symlink(join(ROOT, "node_modules"), join(folder, "node_modules"));
	const file = join(folder, "voice/speech.ts");
	const parts = (await readFile(file, "utf8")).split('"Linh"');
	assert.equal(parts.length, 2);
	await writeFile(file, parts.join('"Nobody"'));
}

/** `isCompared`: VieNeu's files are compared, so it may read. */
async function open(hasLinh: boolean, isCompared = true): Promise<void> {
	t = await testServer({ plugins: hasLinh ? [ROOT] : [] }, context);
	await prepare(t);
	if (!hasLinh) {
		await putMute(join(t.userRoot, "voice"));
		await t.apply(context);
		assert.deepEqual(t.errors, []);
	}
	owner = await machineOwner(t, context);
	session = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const args = { workspace: await things.pi({}, ctx), name: "Goat", input: {}, by };
		return sessionOf((await makeWorkspace(things, SessionWorkspace, args as never, ctx)).workspace);
	}, context);
	await set({ listen: true, speak: true, language: "vi", answers: "every" });
	home = await putVieneu((await t.host.registry(ServerRuntime, context)).value.cacheDir);
	await asOwner(async (ctx) => {
		const vieneu = await ctx.get(VieneuVoice, {});
		// It waits for that.
		if (isCompared) await vieneu.speakers({}, ctx);
		await vieneu.choose({ on: true }, ctx);
	});
}

before(() => open(true));
after(() => t?.close(context));
afterEach(() => mode(undefined));

it("reads by VieNeu, and every kind of end ends its program without a sound", MAC, async () => {
	await asOwner(async (ctx) => {
		const live = await tab(ctx, "one");
		await live.begin({ names: [] }, ctx);
		assert.ok(isVieneu(await live.say({ text: TEXT }, ctx)));
		assert.equal(live.instead.value, null);
	});
	const ends: [string, (live: Awaited<ReturnType<typeof tab>>, ctx: Call) => Promise<unknown>][] = [
		["quiet: his words, or a typed message", (live, ctx) => live.quiet(ctx)],
		["a press, or a lost microphone", (live, ctx) => live.end(ctx)],
		["another page", async (_live, ctx) => (await tab(ctx, "two")).begin({ names: [] }, ctx)],
		[
			"listening turned off",
			async (live, ctx) => {
				await set({ listen: false });
				await assert.rejects(live.hear({ audio: new Uint8Array(3_200) }, ctx));
			},
		],
		["the page or the session is left", async () => {}],
	];
	for (const [what, ends_] of ends) {
		await mode("slow");
		let made: Promise<Uint8Array | null | undefined> | undefined;
		await asOwner(async (ctx) => {
			const live = await tab(ctx, "one");
			await live.begin({ names: [] }, ctx);
			made = live.say({ text: TEXT }, ctx).catch(() => undefined);
			await runs(1, what);
			await ends_(live, ctx);
		});
		await runs(0, what);
		assert.ok(!(await made), `${what}: no sound`);
		await set({ listen: true });
	}
});

it("frees the place of a sentence that was stopped", MAC, async () => {
	await asOwner(async (ctx) => {
		const live = await tab(ctx, "one");
		await live.begin({ names: [] }, ctx);
		for (let time = 0; time < 3; time++) {
			await mode("slow");
			const made = live.say({ text: TEXT }, ctx);
			await runs(1, "it is made");
			await live.quiet(ctx);
			assert.equal(await made, null);
			await mode(undefined);
			assert.ok(isVieneu(await live.say({ text: TEXT }, ctx)), "not by Linh");
		}
		assert.equal(live.instead.value, null);
	});
});

it(
	"refuses the settings' sample while he talks on another page, and ends one that is made when a talk begins",
	MAC,
	async () => {
		const speaker = "mai_anh";
		await asOwner(async (ctx) => {
			const live = await tab(ctx, "one");
			const other = (
				act: (one: Awaited<ReturnType<typeof ctx.get<typeof VieneuVoice>>>, ctx: Call) => Promise<unknown>,
			) => asOwner(async (theirs) => act(await theirs.get(VieneuVoice, {}), theirs));
			await live.begin({ names: [] }, ctx);
			await other(async (one, theirs) => {
				await until(one.talking, (now) => now, within("the talk", theirs));
				await assert.rejects(one.sample({ speaker }, theirs), /during a talk/);
				await live.end(ctx);
				await until(one.talking, (now) => !now, within("its end", theirs));
				assert.ok(isVieneu(await one.sample({ speaker }, theirs)));
				await mode("slow");
				const made = assert.rejects(one.sample({ speaker }, theirs), /during a talk/);
				await runs(1, "it is made");
				await live.begin({ names: [] }, ctx);
				assert.equal(running(), 0, "before the microphone may open");
				await made;
			});
		});
	},
);

it("lets Linh read when it fails or is slow, says so, and tries VieNeu again at his next message", MAC, async () => {
	for (const why of ["fail", "slow"] as const)
		await asOwner(async (ctx) => {
			const live = await tab(ctx, why);
			await live.begin({ names: [] }, ctx);
			await mode(why);
			const first = await live.say({ text: TEXT }, ctx);
			assert.ok(first !== null && !isVieneu(first), why);
			await until(live.instead, (now) => now === "macos", within("Linh", ctx));
			await mode(undefined);
			assert.ok(!isVieneu(await live.say({ text: TEXT }, ctx)), "the voices don't alternate");
			await live.sends({ request: "next", turns: [] }, ctx);
			assert.ok(isVieneu(await live.say({ text: TEXT }, ctx)));
			await live.end(ctx);
			await until(live.instead, (now) => now === null, within("a new talk", ctx));
		});
});

it("lets Linh read while the files are still being compared, and what a removal ends", MAC, async () => {
	await t.close(context);
	await open(true, false);
	await asOwner(async (ctx) => {
		const [live, vieneu] = [await tab(ctx, "one"), await ctx.get(VieneuVoice, {})];
		await live.begin({ names: [] }, ctx);
		const first = await live.say({ text: TEXT }, ctx);
		assert.ok(first !== null && !isVieneu(first), "not compared yet");
		await until(live.instead, (now) => now === "macos", within("Linh", ctx));
		await vieneu.speakers({}, ctx);
		await live.sends({ request: "next", turns: [] }, ctx);
		assert.ok(isVieneu(await live.say({ text: TEXT }, ctx)));
		await mode("slow");
		const made = live.say({ text: TEXT }, ctx);
		await runs(1, "it is made");
		await vieneu.remove({}, ctx);
		assert.equal(running(), 0, "the removal waits for its end");
		const rest = await made;
		assert.ok(rest !== null && !isVieneu(rest), "Linh reads it");
	});
});

it("is silent and says so when VieNeu fails and Linh is missing, until his next message", MAC, async () => {
	await t.close(context);
	await open(false);
	await asOwner(async (ctx) => {
		const live = await tab(ctx, "one");
		await live.begin({ names: [] }, ctx);
		await mode("fail");
		// Any sound here would be another voice's, such as the system's own.
		assert.equal(await live.say({ text: TEXT }, ctx), null);
		await until(live.instead, (now) => now === "none", within("nobody reads", ctx));
		await mode(undefined);
		assert.equal(await live.say({ text: TEXT }, ctx), null);
		await live.sends({ request: "next", turns: [] }, ctx);
		assert.ok(isVieneu(await live.say({ text: TEXT }, ctx)));
		await (await ctx.get(VieneuVoice, {})).choose({ on: false }, ctx);
		await assert.rejects(
			live.say({ text: TEXT }, ctx),
			/no sound of it|spoken/,
			"null would mean: not for the reader",
		);
	});
});
