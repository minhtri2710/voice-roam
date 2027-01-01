// One microphone on a page with Voice and real Bots, in a real browser: every change of what is drawn is noted as the page
// makes it, so also one that no picture would show. Needs PI_ROAM_BROWSER_TESTS=1, CHROMIUM_BIN, and BOTS_OLD and BOTS_NEW as
// in takeover.test.ts: node --import ./test/register.mjs --test test/page.test.ts
import assert from "node:assert/strict";
import { cp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { BOTS } from "../takeover/bots.ts";
import { Takeover } from "../takeover/contract.ts";
import { prepare } from "./helpers.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const { PI_ROAM_BROWSER_TESTS, CHROMIUM_BIN, BOTS_OLD, BOTS_NEW } = process.env;
const skip =
	PI_ROAM_BROWSER_TESTS === "1" && CHROMIUM_BIN && BOTS_OLD && BOTS_NEW
		? process.platform === "darwin"
			? false
			: "needs macOS"
		: "needs PI_ROAM_BROWSER_TESTS=1, CHROMIUM_BIN, BOTS_OLD and BOTS_NEW";
const DEADLINE_MS = 20_000;
/** How long nothing may change before the page counts as done. */
const CALM_MS = 3_000;
/** Longer than Pi waits before it reports a wait for what isn't there. */
const REPORTED_MS = 6_000;
/** How late the copy of Voice answers a page. */
const slow = { ms: 0 };
Object.assign(globalThis, { slowVoice: slow });

/**
 * Notes at each change of the page what is drawn: the message box, Bots' voice, Voice's. Chord's error about a table that is
 * gone is logged as text, as the browser shortens what is inside an object.
 */
const NOTES = `globalThis.notes = [];
const { error } = console;
console.error = (...all) => error(...all.map((one) => (one?.error?.kind === "registry_undeclared" ? JSON.stringify(one) : one)));
const look = () => {
	const has = (what) => document.querySelector(what) !== null;
	const now = [has("[data-composer-field]") && "box", has("[data-voice]:not([data-ours])") && "bots", has("[data-ours]") && "voice"].filter(Boolean).join(" ");
	if (globalThis.notes.at(-1)?.now !== now) globalThis.notes.push({ at: Math.round(performance.now()), now });
};
new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true });`;
type Note = { at: number; now: string };

let p: OpenedPage;
let pi: WorkspaceId;
let sessions: { goat: SessionId; hen: SessionId; plain: SessionId };
const asServer = <A>(act: (ctx: Call) => Promise<A>) => p.server.host.root(act, context);
const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await p.server.client(p.as, context)).root(act, context);
const path = (session: SessionId) => `/w/${pi}/${session}`;

/** The browser's own wait has no deadline: this one names what didn't come, and what was drawn. */
async function waitFor(what: string, expression: string): Promise<void> {
	const end = performance.now() + DEADLINE_MS;
	while (!(await p.browser.evaluate<boolean>(`Boolean(${expression})`))) {
		if (performance.now() > end)
			assert.fail(
				`${what}: not after ${DEADLINE_MS} ms: ${await p.browser.evaluate("JSON.stringify(globalThis.notes)")}`,
			);
		await sleep(50);
	}
}
/** What was drawn since the last call, once it stays and is `last`. */
async function drawn(what: string, last: string): Promise<string[]> {
	const { browser: b } = p;
	const from = await b.evaluate<number>("performance.now()");
	await waitFor(
		what,
		`globalThis.notes?.at(-1)?.now === ${JSON.stringify(last)} && performance.now() - Math.max(${from}, notes.at(-1).at) > ${CALM_MS}`,
	);
	const notes = await b.evaluate<Note[]>("globalThis.notes.splice(0, notes.length - 1).concat(notes)");
	console.log(`${what}: ${notes.map(({ at, now }) => `${at} ms [${now}]`).join(" ")}`);
	const all = notes.map(({ now }) => now);
	assert.deepEqual(
		all.filter((now) => /bots voice/.test(now)),
		[],
		`${what}: never two`,
	);
	return all;
}
/** How often `who` came. */
const came = (notes: readonly string[], who: string) =>
	notes.filter((now, at) => now.split(" ").includes(who) && !(notes[at - 1] ?? "").split(" ").includes(who)).length;

async function load(session: SessionId): Promise<void> {
	await p.open("/_pi-roam/signed-in");
	await p.open(path(session));
}
/** As a link in the page goes there: without a new document. */
async function go(session: SessionId): Promise<void> {
	await p.browser.evaluate(
		`(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(path(session))}; document.body.append(a); a.click(); a.remove(); })()`,
	);
	await waitFor("the next session", `location.pathname.endsWith("/${session}")`);
}
async function turn(on: boolean): Promise<void> {
	const { plugins } = (await p.server.host.registry(ServerRuntime, context)).value;
	const answer = await plugins.change({ kind: "switch", request: { plugins: [BOTS], on } } as never, context);
	assert.equal(answer.kind, "delivered", JSON.stringify(answer));
}
/** Another Bots over the one that is there. */
async function update(to: "old" | "new"): Promise<void> {
	await putBots(to);
	await p.server.apply(context);
}
const copyOf = (from: string, to: string) =>
	cp(from, to, {
		recursive: true,
		filter: (file) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(file.slice(from.length)),
	});
const putBots = (kind: "old" | "new") =>
	copyOf(kind === "old" ? BOTS_OLD! : BOTS_NEW!, join(p.server.userRoot, "bots"));
/** Nothing reported, also not late, but for `undeclared` of Chord's errors that Bots' table is gone. */
async function quiet(undeclared = 0): Promise<void> {
	await sleep(REPORTED_MS);
	const isAbout = (error: string) => /registry_undeclared/.test(error) && /voice-elsewhere/.test(error);
	const { errors } = p.browser;
	assert.deepEqual([errors.filter((one) => !isAbout(one)), p.server.errors, p.server.pageErrors], [[], [], []]);
	assert.equal(errors.filter(isAbout).length, undeclared, "errors that Bots' table is gone");
}

/** Voice as it is, but its parts on the page can be told from Bots', and its server answers a page as late as asked. */
async function putVoice(folder: string): Promise<void> {
	await copyOf(ROOT, folder);
	await symlink(join(ROOT, "node_modules"), join(folder, "node_modules"));
	const change = async (file: string, from: string, to: string, times: number) => {
		const parts = (await readFile(join(folder, file), "utf8")).split(from);
		assert.equal(parts.length - 1, times, `${file}: ${from}`);
		await writeFile(join(folder, file), parts.join(to));
	};
	await change("voice/voice.tsx", " data-voice=", ' data-ours="" data-voice=', 2);
	const late = "self.open(() => new Promise((done) => setTimeout(done, (globalThis as any).slowVoice.ms)), () => {});";
	const rows = "const rows = self.liveQuery(";
	await change("takeover/meets-server.ts", rows, `${late} ${rows}`, 1);
	await change("takeover/server.ts", rows, `${late} ${rows}`, 1);
}

before(async () => {
	if (skip) return;
	p = await openPage(
		{ plugins: [], as: owner, viewport: DESKTOP, ownServer: "it turns a plugin off and on" },
		context,
	);
	await prepare(p.server, true);
	await mkdir(p.server.userRoot, { recursive: true });
	await putVoice(join(p.server.userRoot, "voice"));
	await putBots("new");
	await symlink(join(BOTS_NEW!, "node_modules"), join(p.server.userRoot, "bots", "node_modules"));
	await p.server.apply(context);
	assert.deepEqual(p.server.errors, []);
	const { CoordinatorKind, SettingsKind } = await import(join(BOTS_NEW!, "contract.ts"));
	const by = { kind: "person", person: p.as.person } as const;
	const edit = (held: unknown) => withTicks(held as never, "edit" as never) as never as Record<string, Edit>;
	type Edit = (args: unknown, ctx: Call) => Promise<null>;
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const session = async (name: string) =>
			sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by }, ctx)).workspace,
			);
		const coordinator = async (name: string) => {
			const { thing } = await makeThing(
				things,
				CoordinatorKind,
				{ workspace: pi, name, input: {}, by } as never,
				ctx,
			);
			const its = await session(`${name}'s`);
			await edit(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing } as never)).takeOn!(
				{ session: its },
				ctx,
			);
			return its;
		};
		sessions = { goat: await coordinator("Goat"), hen: await coordinator("Hen"), plain: await session("Notes") };
	});
	const thing = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", within("settings", ctx)),
	);
	await asOwner(async (ctx) => {
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing } as never);
		await edit(held).set!({ voice: { listen: true, speak: true, language: "en" } }, ctx);
	});
	await p.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: NOTES });
	// The small program is compiled at the first look: not what is measured.
	await load(sessions.goat);
	await waitFor("Bots' microphone at first", "document.querySelector('[data-voice]') !== null");
});
after(async () => {
	await p?.close(context);
});

// In this order: a takeover isn't taken back.
const cases = { skip, timeout: 240_000 };
it("leaves the microphone to Bots before the takeover, and changes over once with it", cases, async () => {
	for (const ms of [0, 1_500]) {
		slow.ms = ms;
		await load(sessions.goat);
		const notes = await drawn(`load before the takeover, answer after ${ms} ms`, "box bots");
		assert.deepEqual([came(notes, "bots"), came(notes, "voice")], [1, 0]);
	}
	slow.ms = 0;
	await go(sessions.plain);
	assert.equal(came(await drawn("to an ordinary session before the takeover", "box"), "voice"), 0);
	await go(sessions.goat);
	await drawn("back", "box bots");
	assert.deepEqual(await asOwner(async (ctx) => (await ctx.get(Takeover, {})).take({}, ctx)), { failed: null });
	const notes = await drawn("taken over", "box voice");
	assert.deepEqual([came(notes.slice(1), "bots"), came(notes, "voice")], [0, 1]);
	await quiet();
});

it("draws Voice's microphone alone as the page loads after the takeover", cases, async () => {
	for (const ms of [0, 1_500]) {
		slow.ms = ms;
		await load(sessions.goat);
		const notes = await drawn(`load after the takeover, answer after ${ms} ms`, "box voice");
		assert.equal(came(notes, "voice"), 1);
		// Held back, Bots keeps its own until the answer: only measured.
		if (ms === 0) assert.equal(came(notes, "bots"), 0, "a flash of Bots' microphone");
	}
	slow.ms = 0;
	await quiet();
});

it("draws it once in the next session", cases, async () => {
	await load(sessions.goat);
	await drawn("before", "box voice");
	for (const to of ["hen", "plain", "goat"] as const) {
		await go(sessions[to]);
		const notes = await drawn(`to ${to}`, "box voice");
		assert.equal(came(notes, "bots"), 0);
		assert.ok(came(notes.slice(1), "voice") <= 1);
	}
	await quiet();
});

it("keeps to one while Bots is turned off and on, and loads without it", cases, async () => {
	await load(sessions.goat);
	await drawn("before", "box voice");
	await turn(false);
	assert.equal(came(await drawn("Bots turned off", "box voice"), "bots"), 0);
	for (const ms of [0, 1_500]) {
		slow.ms = ms;
		await load(sessions.goat);
		const notes = await drawn(`load without Bots, answer after ${ms} ms`, "box voice");
		assert.deepEqual([came(notes, "bots"), came(notes, "voice")], [0, 1]);
	}
	slow.ms = 0;
	await quiet();
	await turn(true);
	// How long Bots' own shows here is measured.
	await drawn("Bots turned on", "box voice");
	await quiet();
});

it("does nothing beside a Bots set back, and has it again once that is updated", cases, async () => {
	await load(sessions.goat);
	await drawn("before", "box voice");
	await update("old");
	await drawn("Bots set back", "box bots");
	// The table went away under the open page: one error, and the page goes on.
	await quiet(1);
	await go(sessions.plain);
	assert.equal(came(await drawn("to an ordinary session beside an old Bots", "box"), "voice"), 0);
	await go(sessions.goat);
	await drawn("back beside an old Bots", "box bots");
	await load(sessions.goat);
	assert.equal(came(await drawn("load beside an old Bots", "box bots"), "voice"), 0);
	await quiet(1);
	await update("new");
	await drawn("Bots updated", "box voice");
	await quiet(1);
});
