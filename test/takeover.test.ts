// Voice beside Bots on a real server: none, a stand-in, and real ones where BOTS_OLD and BOTS_NEW name their folders.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, type PagePerson, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, type Settings, SettingsKind } from "../contract.ts";
import { settingsAt, settingsRows } from "../src/places.ts";
import { Takeover } from "../takeover/contract.ts";
import { HasTable, Meets } from "../takeover/meets.ts";
import { Voice } from "../voice/contract.ts";
import { LiveVoice } from "../voice/live-contract.ts";
import { RATE, wavOf } from "../voice/wav.ts";
import { changeBots, standInBots, told } from "./bots.ts";
import { prepare } from "./helpers.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** Longer than Pi waits before it reports a wait for what isn't there. */
const REPORTED_MS = 6_000;
const VI = { listen: true, speak: true, language: "vi" } as const;
const EN = { listen: true, speak: false, language: "en" } as const;
const OFF = { listen: false, speak: false, language: "en" } as const;

const folders: string[] = [];
after(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))));
async function standIn(): Promise<string> {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "voice-bots-")));
	folders.push(folder);
	await standInBots(join(folder, "bots"));
	return join(folder, "bots");
}

async function open(...plugins: string[]) {
	const t = await testServer({ plugins: [ROOT, ...plugins] }, context);
	await prepare(t);
	const owner = await machineOwner(t, context);
	const asServer = <A>(act: (ctx: Call) => Promise<A>) => t.host.root(act, context);
	const as = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
		(await t.client(who, context)).root(act, context);
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	return {
		t,
		owner,
		pi,
		asServer,
		as,
		look: (who = owner) => as(who, async (ctx) => (await ctx.get(Takeover, {})).look({}, ctx)),
		take: (who = owner) => as(who, async (ctx) => (await ctx.get(Takeover, {})).take({}, ctx)),
		taken: () => as(owner, async (ctx) => (await ctx.get(Takeover, {})).taken.value),
		hex: () => as(owner, async (ctx) => (await (await ctx.get(Voice, {})).hearing({}, ctx)).hex),
		at: (workspace: WorkspaceId): Promise<Settings> => asServer((ctx) => settingsAt(workspace, ctx)),
		place: (name: string) =>
			asServer(async (ctx) => {
				const by = { kind: "person", person: owner.person } as const;
				const args = { workspace: pi, name, input: {}, by };
				return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
			}),
	};
}
/** The one settings thing of a kind, once it is made. */
const seeded = async (kind: string, ctx: Call) =>
	(await until((await ctx.get(OneThing, { kind: kind as never })).thing, (id) => id !== "", ctx)) as never;
type Opened = Awaited<ReturnType<typeof open>>;

async function isOff({ t, owner, pi, as, at, taken, hex, place }: Opened) {
	assert.deepEqual(await at(pi), FIRST_SETTINGS);
	const session = sessionOf(await place("Fresh"));
	const { listen, speak } = await as(owner, async (ctx) => (await ctx.get(Voice, {})).check({ session }, ctx));
	assert.deepEqual({ listen, speak }, { listen: "off", speak: "off" });
	assert.equal(await taken(), false);
	assert.equal(await hex(), false);
	await sleep(REPORTED_MS);
	assert.deepEqual(t.errors, []);
}

it("loads without Bots, all off, reports nothing and has nothing to take over", async () => {
	const opened = await open();
	try {
		assert.deepEqual(await opened.look(), { bots: "none", mayTake: true });
		await assert.rejects(opened.take(), /Bots is none/);
		await isOff(opened);
	} finally {
		await opened.t.close(context);
	}
});

it("keeps settings of its own by place, changed by its Admins alone", async () => {
	const { t, owner, pi, as, asServer, at, place } = await open();
	try {
		const thing = await asServer((ctx) => seeded(SettingsKind.name, ctx));
		const settings = (ctx: Call) => ctx.get(SettingsKind.contract, { workspace: pi, thing });
		await as(owner, async (ctx) =>
			withTicks(await settings(ctx), "edit")!.set({ listen: true, answers: "every" }, ctx),
		);
		const now = { ...FIRST_SETTINGS, listen: true, answers: "every" };
		assert.deepEqual(await at(pi), now);
		const [own, plain] = [await place("Own"), await place("Plain")];
		await asServer(async (ctx) => {
			const args = {
				workspace: own,
				name: "Voice",
				input: VI,
				by: { kind: "person", person: owner.person },
			} as const;
			await makeThing(await ctx.get(Things, {}), SettingsKind, args, ctx);
		});
		assert.deepEqual(await at(own), { ...FIRST_SETTINGS, ...VI });
		assert.deepEqual(await at(plain), now);
		const editor = await person(t, { name: "Eve", in: [pi], role: "editor" }, context);
		await as(editor, async (ctx) => assert.equal(withTicks(await settings(ctx), "edit"), undefined));
	} finally {
		await t.close(context);
	}
});

it("copies every place and Hex once, for an Admin of this Pi, and keeps it over a restart", async () => {
	const opened = await open(await standIn());
	const { owner, pi, asServer, at, place, look, take, taken, hex } = opened;
	let { t } = opened;
	try {
		const [shop, had, quiet, plain] = [
			await place("Shop"),
			await place("Had"),
			await place("Quiet"),
			await place("Plain"),
		];
		await asServer(async (ctx) => {
			const args = {
				workspace: had,
				name: "Mine",
				input: { ...EN, answers: "every" },
				by: { kind: "person", person: owner.person },
			} as const;
			await makeThing(await ctx.get(Things, {}), SettingsKind, args, ctx);
		});
		told.hex = true;
		told.places = [
			{ workspace: pi, name: "Pi", voice: VI },
			{ workspace: shop, name: "Shop", voice: EN },
			{ workspace: had, name: "Had", voice: VI },
			{ workspace: quiet, name: "Quiet", voice: OFF },
		];
		const admin = await person(t, { name: "Sol", in: [shop], role: "admin" }, context);
		assert.deepEqual(await look(admin), { bots: "new", mayTake: false });
		await assert.rejects(take(admin), /only an Admin of this Pi/);
		assert.deepEqual(await at(pi), FIRST_SETTINGS);

		assert.deepEqual(await look(), { bots: "new", mayTake: true });
		assert.deepEqual(await Promise.all([take(), take()]), [{ failed: null }, { failed: null }]);
		const copied = { ...FIRST_SETTINGS, ...VI };
		assert.deepEqual(await at(pi), copied);
		assert.deepEqual(await at(plain), copied);
		assert.deepEqual(await at(shop), { ...FIRST_SETTINGS, ...EN });
		assert.deepEqual(await at(had), { ...copied, answers: "every" });
		assert.deepEqual(await at(quiet), FIRST_SETTINGS);
		const rows = await asServer((ctx) => settingsRows(shop, ctx));
		assert.equal(rows.filter(({ from }) => from === null).length, 1);
		assert.ok(idOf(SettingsKind, rows.find(({ from }) => from === null)!));
		assert.equal(await hex(), true);
		assert.equal(await taken(), true);

		told.places[0]!.voice = EN;
		assert.deepEqual(await take(), { failed: null });
		assert.deepEqual(await at(pi), copied, "copied once");
		t = await t.restart(context);
		const after = await (await t.client(owner, context)).root(
			async (ctx) => (await ctx.get(Takeover, {})).taken.value,
			context,
		);
		assert.equal(after, true);
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
	}
});

it("doesn't take over when a place can't be copied, names it, and can be asked again", async () => {
	const { t, pi, at, place, take, taken, hex } = await open(await standIn());
	try {
		const shop = await place("Shop");
		told.hex = true;
		told.places = [
			{ workspace: pi, name: "Pi", voice: OFF },
			{ workspace: "01a2c0a5-c53f-7022-b9a7-dc4c45d02899", name: "Gone", voice: VI },
			{ workspace: shop, name: "Shop", voice: VI },
		];
		assert.deepEqual(await take(), { failed: { workspace: told.places[1]!.workspace, name: "Gone" } });
		assert.equal(await taken(), false);
		assert.equal(await hex(), false);
		assert.deepEqual(await at(shop), FIRST_SETTINGS);
		told.places.splice(1, 1);
		assert.deepEqual(await take(), { failed: null });
		assert.deepEqual(await at(shop), { ...FIRST_SETTINGS, ...VI });
		assert.equal(await taken(), true);
	} finally {
		await t.close(context);
	}
});

it("knows Bots as none while it is turned off", async () => {
	const { t, owner, as, asServer, look } = await open();
	try {
		await standInBots(join(t.userRoot, "bots"));
		await t.apply(context);
		assert.equal((await look()).bots, "new");
		const turn = (on: boolean) =>
			asServer(async (ctx) =>
				(await t.host.registry(ServerRuntime, context)).value.plugins.change(
					{ kind: "switch", request: { plugins: ["beowulf.bots"], on } } as never,
					ctx,
				),
			);
		const alone = (is: boolean) =>
			as(owner, async (ctx) =>
				until((await ctx.get(Takeover, {})).alone, (now) => now === is, within(`alone ${is}`, ctx)),
			);
		await alone(false);
		await turn(false);
		assert.equal((await look()).bots, "none");
		await alone(true);
		await turn(true);
		assert.equal((await look()).bots, "new");
		await alone(false);
	} finally {
		await t.close(context);
	}
});

it("does no speech beside a Bots that can't step aside or before the takeover is whole", async () => {
	const { t, owner, pi, as, asServer, place, take } = await open();
	const bots = join(t.userRoot, "bots");
	try {
		const session = sessionOf(await place("Fresh"));
		const thing = await asServer((ctx) => seeded(SettingsKind.name, ctx));
		await as(owner, async (ctx) =>
			withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing }), "edit")!.set(
				{ listen: true, speak: true },
				ctx,
			),
		);
		const does = (is: boolean, why: string) =>
			as(owner, async (ctx) => {
				const voice = await ctx.get(Voice, {});
				const { listen, speak } = await voice.check({ session }, ctx);
				assert.deepEqual([listen !== "off", speak !== "off"], [is, is], why);
				const isOff = (act: Promise<unknown>) =>
					act.then(
						() => false,
						(error) => /voice is off/.test(String(error)),
					);
				const audio = wavOf(new Float32Array(RATE));
				assert.equal(await isOff(voice.transcribe({ session, audio }, ctx)), !is, `${why}: dictates`);
				assert.equal(await isOff(voice.speak({ session, after: 0 as never }, ctx)), !is, `${why}: reads`);
				if (is) return;
				const live = await ctx.get(LiveVoice, { session, tab: "one" });
				assert.equal(await live.can({}, ctx), false, why);
				await assert.rejects(live.begin({ names: [] }, ctx), /voice is off/, why);
			});
		await does(true, "no Bots");
		await standInBots(bots, "old");
		await t.apply(context);
		await does(false, "an old Bots");
		await changeBots(bots, "new");
		await t.apply(context);
		await does(false, "not taken over");
		told.hex = false;
		told.places = [
			{ workspace: pi, name: "Pi", voice: VI },
			{ workspace: "01a2c0a5-c53f-7022-b9a7-dc4c45d02899", name: "Gone", voice: VI },
		];
		assert.notEqual((await take()).failed, null);
		await does(false, "a takeover that failed halfway");
		told.places.splice(1, 1);
		assert.deepEqual(await take(), { failed: null });
		await does(true, "taken over");
		await changeBots(bots, "old");
		await t.apply(context);
		await does(false, "Bots set back");
	} finally {
		await t.close(context);
	}
});

it("tells a page of the takeover only while that page has Bots' table", async () => {
	const { t, owner, pi, as, take } = await open(await standIn());
	try {
		told.hex = false;
		told.places = [{ workspace: pi, name: "Pi", voice: VI }];
		await as(owner, (ctx) => assert.rejects(ctx.get(Meets, { page: "one" }), /doesn't have Bots' table/));
		await as(owner, async (ctx) => {
			await ctx.get(HasTable, { page: "one" });
			const { taken } = await ctx.get(Meets, { page: "one" });
			assert.equal(taken.value, false);
			await assert.rejects(ctx.get(Meets, { page: "two" }), /doesn't have Bots' table/);
			await take();
			await until(taken, (is) => is, ctx);
		});
		await as(owner, (ctx) => assert.rejects(ctx.get(Meets, { page: "one" }), /doesn't have Bots' table/));
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
	}
});

const { BOTS_OLD, BOTS_NEW } = process.env;
it("stands beside a real Bots that can't step aside", { skip: !BOTS_OLD && "needs BOTS_OLD" }, async () => {
	const opened = await open(BOTS_OLD!);
	try {
		assert.deepEqual(await opened.look(), { bots: "old", mayTake: true });
		await assert.rejects(opened.take(), /Bots is old/);
		await isOff(opened);
	} finally {
		await opened.t.close(context);
	}
});

it("takes over from a real Bots that can step aside", { skip: !BOTS_NEW && "needs BOTS_NEW" }, async () => {
	const opened = await open(BOTS_NEW!);
	const { t, owner, pi, asServer, as, at, look, take, taken, hex } = opened;
	try {
		await isOff(opened);
		assert.deepEqual(await look(), { bots: "new", mayTake: true });
		const { SettingsKind: BotsSettings } = await import(join(BOTS_NEW!, "contract.ts"));
		const { BotsVoice } = await import("../takeover/bots.ts");
		const thing = await asServer((ctx) => seeded("beowulf.bots.settings", ctx));
		await as(owner, async (ctx) => {
			const held = (await ctx.get(BotsSettings.contract, { workspace: pi, thing } as never)) as never;
			await (withTicks(held, "edit" as never) as never as { set: (a: unknown, c: Call) => Promise<null> }).set(
				{ voice: VI },
				ctx,
			);
			await (await ctx.get(BotsVoice, {})).setHearing({ hex: true }, ctx);
		});
		assert.deepEqual(await take(), { failed: null });
		assert.deepEqual(await at(pi), { ...FIRST_SETTINGS, ...VI });
		assert.equal(await hex(), true);
		assert.equal(await taken(), true);
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
	}
});
