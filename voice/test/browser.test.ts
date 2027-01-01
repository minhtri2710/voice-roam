// The microphone, the warning and the settings in a real browser beside a real Bots, heard and read by macOS, with a test model.
// The microphone is a stand-in that says what `say` recorded; nothing is played aloud. On a Mac, with BOTS_OLD and BOTS_NEW as
// in test/takeover.test.ts: PI_ROAM_BROWSER_TESTS=1 CHROMIUM=<chromium> CHROMIUM_BIN=voice/test/chromium.sh
// node --import ./test/register.mjs --test voice/test/browser.test.ts
// The case about a decision card also needs INBOX, the folder of the plugin Inbox with its node_modules.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SettingsKind } from "../../contract.ts";
import { prepare } from "../../test/helpers.ts";
import { ready } from "../live-text.ts";
import { FOUND_KEEP_MS } from "../speech.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const { PI_ROAM_BROWSER_TESTS, CHROMIUM, CHROMIUM_BIN, BOTS_OLD, BOTS_NEW, INBOX } = process.env;
const skip =
	process.platform !== "darwin"
		? "needs macOS"
		: PI_ROAM_BROWSER_TESTS === "1" &&
				CHROMIUM &&
				CHROMIUM_BIN?.endsWith("voice/test/chromium.sh") &&
				BOTS_OLD &&
				BOTS_NEW
			? false
			: "needs PI_ROAM_BROWSER_TESTS=1, CHROMIUM, CHROMIUM_BIN=voice/test/chromium.sh, BOTS_OLD and BOTS_NEW";
const DEADLINE_MS = 20_000;
const BROKEN = "The build is green. Two more jobs are still running on the other machine";
const ANSWER = "Everything there is green. Nothing else needs you today.";
/** Written for about seven seconds, and read for more than twice as long. */
const LONG =
	"Two jobs are running on the build machine now. The third one still waits for its turn there. Nothing in the shop is red since this morning. I will tell you when all of them are done. The tests of the first one have passed already. The second one needs a few more minutes.";
const CARD = { title: "The cart", questions: [{ text: "Keep it?", kind: "confirm" }] };
const ASK = `return await tools.beowulf__inbox__tools__ask(${JSON.stringify(CARD)})`;
const SIZES = [
	["1280", DESKTOP],
	["380", { ...PHONE, width: 380 }],
] as const;
/** What the copy of Voice takes this machine for. */
const machine = { platform: process.platform as string, noLive: false };
Object.assign(globalThis, { voiceMachine: machine });

/** A room in place of the microphone: `speak()` is he. Chord's errors are logged as text, whole. */
const ROOM = `const { error } = console;
	console.error = (...all) => error(...all.map((one) => { try { return one?.kind ? JSON.stringify(one) : one; } catch { return one; } }));
	const connect = AudioNode.prototype.connect; let room; globalThis.asked = 0; globalThis.sounds = 0;
	AudioNode.prototype.connect = function (to, ...more) {
		if (to instanceof AudioDestinationNode && this instanceof AnalyserNode) room = this.context.createMediaStreamDestination();
		if (to instanceof AnalyserNode && this instanceof AudioBufferSourceNode) sounds++;
		return connect.call(this, to, ...more);
	};
	MediaDevices.prototype.getUserMedia = async () => { asked++; room ??= new AudioContext().createMediaStreamDestination(); return room.stream; };
	globalThis.isOpen = () => room !== undefined && room.stream.getTracks().some((one) => one.readyState === "live");
	globalThis.speak = async (sound) => {
		const source = room.context.createBufferSource();
		source.buffer = await room.context.decodeAudioData(Uint8Array.from(atob(sound), (one) => one.charCodeAt(0)).buffer);
		connect.call(source, room); source.start();
	};`;
const TALK = "[data-voice] [data-talk]";
const DETAILS = "[data-voice-details]";
const FIELD = "[data-composer-field] [contenteditable=true]";

let p: OpenedPage;
let folder: string;
let pi: WorkspaceId;
let sessions: Record<
	| "notes"
	| "ideas"
	| "jobs"
	| "broken"
	| "touch"
	| "mouse"
	| "card"
	| "stop"
	| "rest"
	| "gone"
	| "key"
	| "cardStop"
	| "again"
	| "menuKey"
	| "menuMouse"
	| "accept",
	SessionId
>;
let settingsPath: string;
let said: string;
const asServer = <A>(act: (ctx: Call) => Promise<A>) => p.server.host.root(act, context);
const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await p.server.client(p.as, context)).root(act, context);
const settingsThing = (kind: { readonly name: string }) =>
	asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: kind.name as never })).thing, (id) => id !== "", within("settings", ctx)),
	);
const answers = (session: SessionId) =>
	asServer(
		async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({ entries: 20 }, ctx)).answers.length,
	);

async function waitFor(what: string, expression: string): Promise<void> {
	const end = performance.now() + DEADLINE_MS;
	while (!(await p.browser.evaluate<boolean>(`Boolean(${expression})`))) {
		if (performance.now() > end) {
			await p.browser.screenshot(join(SHOTS, "failed.png"));
			assert.fail(`${what}: not after ${DEADLINE_MS} ms`);
		}
		await sleep(50);
	}
}
const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const live = (state: string) => waitFor(state, there(`[data-live="${state}"]`));
/** Presses the middle of what `find` gives, once it is on top and stands still; `times` within a double click. */
async function press(what: string, find: string, times = 1): Promise<void> {
	const { browser: b } = p;
	const box = `(() => { const e = ${find}; if (!e || e.disabled) return null; e.scrollIntoView({ block: "nearest" });
		const r = e.getBoundingClientRect(); const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
		const hit = document.elementFromPoint(at.x, at.y); return hit && (e.contains(hit)) ? at : null; })()`;
	await waitFor(
		what,
		`(() => { const was = globalThis.wasAt; globalThis.wasAt = JSON.stringify(${box}); return wasAt !== "null" && wasAt === was; })()`,
	);
	// A person reads the warning first; a press right after it opened accepts nothing.
	if (what === "Start talking") await sleep(700);
	const at = await b.evaluate<{ x: number; y: number }>(box);
	for (let click = 1; click <= times; click++) {
		if (click > 1) await sleep(150);
		for (const type of ["mousePressed", "mouseReleased"])
			await b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: 1, clickCount: click });
	}
}
const one = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const named = (text: string) =>
	`[...document.querySelectorAll("button")].find((one) => one.textContent.includes(${JSON.stringify(text)}))`;
const textOf = (selector: string) => p.browser.evaluate<string>(`${one(selector)}.textContent`);
async function shot(name: string): Promise<void> {
	await sleep(600);
	assert.ok(
		await p.browser.evaluate("document.documentElement.scrollWidth <= innerWidth"),
		`${name}: nothing is wider`,
	);
	await p.browser.screenshot(join(SHOTS, `${name}.png`));
}
async function open(path: string): Promise<void> {
	await p.open("/_pi-roam/signed-in");
	await p.open(path);
}
const path = (session: SessionId) => `/w/${pi}/${session}`;
async function speaks(language: "en" | "vi"): Promise<void> {
	await asOwner(async (ctx) =>
		(await ctx.get(MyPreferences, { key: "pi.chrome.language" })).set({ version: 1, value: language }, ctx),
	);
}
/** Pi names each text of its own that has no Vietnamese; of Voice's there may be none, and nothing else. */
function quiet(): void {
	const isPis = (error: string) => /"kind":"messages"/.test(error) && !/beowulf\.voice/.test(error);
	assert.deepEqual(
		[p.browser.errors.filter((error) => !isPis(error)), p.server.errors, p.server.pageErrors],
		[[], [], []],
	);
}
const putBots = (from: string) =>
	cp(from, join(p.server.userRoot, "bots"), {
		recursive: true,
		filter: (file) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(file.slice(from.length)),
	});

before(async () => {
	if (skip) return;
	folder = await mkdtemp(join(tmpdir(), "voice-page-"));
	await mkdir(SHOTS, { recursive: true });
	const file = join(folder, "said.wav");
	const args = [
		"-v",
		"Samantha",
		"-o",
		file,
		"--data-format=LEI16@48000",
		"--",
		"Please check the build of the shop.",
	];
	// macOS's `say` now and then never ends; here it only makes the recording.
	for (let tries = 1; ; tries++)
		try {
			execFileSync("/usr/bin/say", args, { timeout: 10_000, killSignal: "SIGKILL" });
			break;
		} catch (error) {
			if ((error as { code?: string }).code !== "ETIMEDOUT" || tries === 5) throw error;
		}
	said = (await readFile(file)).toString("base64");
	// Pi's test model, writing as slowly as a real one. Its own name is reserved for Pi's plugins.
	const model = join(folder, "model");
	await cp(TEST_MODEL_PROVIDER, model, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(folder, "node_modules"));
	const drop = `if (script[0] !== ${JSON.stringify(BROKEN)}) return faux.provider.streamSimple(model, context, options);
		if (dropped) faux.setResponses([answerOf(script[1])]);
		const stream = faux.provider.streamSimple(model, context, options);
		if (!dropped) {
			dropped = true;
			const push = stream.push.bind(stream);
			stream.push = event => push(event.type === "done" ? {
				type: "error", reason: "error",
				error: { ...event.message, content: [], stopReason: "error", errorMessage: "stream was interrupted" }
			} : event);
		}
		return stream;`;
	const slow = "fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: 9 })";
	for (const [name, from, to] of [
		["plugin.json", '"pi.test-model-provider"', '"beowulf.slow-model", "version": "0.0.0"'],
		["contract.ts", 'plugin("pi.test-model-provider")', 'plugin("beowulf.slow-model")'],
		["worker.ts", "export function scripted", "let dropped = false;\nexport function scripted"],
		["worker.ts", "fauxProvider({ provider: FAUX_PROVIDER })", slow],
		// Let the partial reach the page, but finish the stream with a retryable error carrying no text.
		["worker.ts", "return faux.provider.streamSimple(model, context, options);", drop],
	] as const) {
		const text = await readFile(join(model, name), "utf8");
		assert.equal(text.split(from).length, 2, name);
		await writeFile(join(model, name), text.replace(from, to));
	}
	const { FauxModelProvider } = await import(join(model, "contract.ts"));
	p = await openPage({ plugins: [model], as: owner, viewport: DESKTOP, ownServer: "it changes plugins" }, context);
	await prepare(p.server, true);
	const voice = join(p.server.userRoot, "voice");
	await cp(ROOT, voice, {
		recursive: true,
		filter: (at) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(at.slice(ROOT.length)),
	});
	await symlink(join(ROOT, "node_modules"), join(voice, "node_modules"));
	const server = await readFile(join(voice, "voice/server.ts"), "utf8");
	assert.equal(server.split("platform: platform()").length, 2);
	await writeFile(
		join(voice, "voice/server.ts"),
		server.replace(
			"platform: platform()",
			"get platform() { platform(); return (globalThis as any).voiceMachine.platform; }",
		),
	);
	const live = await readFile(join(voice, "voice/live-server.ts"), "utf8");
	const can = "can: (_args, ctx) =>";
	assert.equal(live.split(can).length, 2);
	await writeFile(
		join(voice, "voice/live-server.ts"),
		live.replace(can, `${can} (globalThis as any).voiceMachine.noLive ? Promise.resolve(false) :`),
	);
	await putBots(BOTS_NEW!);
	await symlink(join(BOTS_NEW!, "node_modules"), join(p.server.userRoot, "bots", "node_modules"));
	if (INBOX) {
		const inbox = join(p.server.userRoot, "inbox");
		await cp(INBOX, inbox, {
			recursive: true,
			filter: (at) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(at.slice(INBOX.length)),
		});
		await symlink(join(INBOX, "node_modules"), join(inbox, "node_modules"));
	}
	await p.server.apply(context);
	assert.deepEqual(p.server.errors, []);
	const by = { kind: "person", person: p.as.person } as const;
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const session = async (name: string, script: readonly string[]) => {
		return asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const its = { workspace: pi, name: `${name}'s model`, input: { script }, by } as never;
			const { thing: provider } = await makeThing(things, FauxModelProvider, its, ctx);
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } };
			const made = { workspace: pi, name, input, by } as never;
			return sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace);
		});
	};
	sessions = {
		notes: await session("Notes", [ANSWER]),
		ideas: await session("Ideas", [ANSWER]),
		broken: await session("Broken", [BROKEN, ANSWER]),
		jobs: await session("Jobs", [LONG, "The report is in."]),
		touch: await session("Touch", [ANSWER]),
		mouse: await session("Mouse", [ANSWER]),
		key: await session("Key", [ANSWER]),
		// The same words once more are taken for the last answer told again, and read only when they are done.
		stop: await session(
			"Stop",
			["First", "Second", "Third", "Fourth", "Fifth", "Sixth"].map((nth) => `${nth} look at it. ${LONG}`),
		),
		rest: await session("Rest", [LONG]),
		gone: await session("Gone", [ANSWER]),
		card: await session("Card", [callAnswer("codemode", { code: ASK }), LONG, ANSWER]),
		cardStop: await session("Card, stopped", [callAnswer("codemode", { code: ASK }), LONG, ANSWER]),
		again: await session("Again", [LONG, ANSWER]),
		menuKey: await session("Menu, key", [ANSWER]),
		menuMouse: await session("Menu, mouse", [ANSWER]),
		accept: await session("Accept", [ANSWER]),
	};
	const bots = (await import(join(BOTS_NEW!, "contract.ts"))).SettingsKind;
	const thing = await settingsThing(bots);
	await asOwner(async (ctx) => {
		const held = withTicks(
			(await ctx.get(bots.contract, { workspace: pi, thing } as never)) as never,
			"edit" as never,
		);
		await (held as never as { set: (next: unknown, ctx: Call) => Promise<null> }).set(
			{ voice: { listen: true, speak: true, language: "en" } },
			ctx,
		);
	});
	settingsPath = `/at/w/${pi}/t/${await settingsThing(SettingsKind)}/settings`;
	await p.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: ROOM });
});
after(async () => {
	await p?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

const cases = { skip, timeout: 170_000 };
const settingsNow = async () => {
	const thing = await settingsThing(SettingsKind);
	return asOwner(async (ctx) => {
		const held = withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never }), "read")!;
		return until(held.settings, () => true, within("settings", ctx));
	});
};

it("takes over in the settings, in Vietnamese, and a double click changes nothing else", cases, async () => {
	await speaks("vi");
	for (const [size, viewport] of SIZES) {
		await p.browser.size(viewport);
		await open(settingsPath);
		await waitFor("the takeover", named("Tiếp quản từ Bots"));
		await shot(`settings-before-${size}-vi`);
	}
	// On the phone: there the row under it comes closest.
	await press("the takeover", named("Tiếp quản từ Bots"), 2);
	await waitFor("taken over", named("Đã tiếp quản từ Bots"));
	await sleep(1_500);
	assert.deepEqual(await settingsNow(), { listen: true, speak: true, language: "en", answers: "spoken" });
	for (const [size, viewport] of SIZES) {
		await p.browser.size(viewport);
		await open(settingsPath);
		await waitFor("the settings", "document.body.innerText.includes('Chỉ khi bạn đã nói')");
		await shot(`settings-${size}-vi`);
	}
	quiet();
});

it(
	"warns once in each session, sends what was said and reads the answer, but not one to a typed message",
	cases,
	async () => {
		const { browser: b } = p;
		await speaks("en");
		await b.size(DESKTOP);
		await open(path(sessions.notes));
		await waitFor("the microphone", there(TALK));
		assert.equal(await b.evaluate("document.querySelectorAll('[data-voice]').length"), 1);
		await press("the message box", one(FIELD));
		await b.call("Input.insertText", { text: "Typed by hand" });
		await b.evaluate(
			"globalThis.read = 0; new MutationObserver(() => { if (document.querySelector('[data-speaking]')) read++; }).observe(document, { childList: true, subtree: true, attributes: true }), 0",
		);
		await press("send", one("[data-composer-send]"));
		await waitFor("the answer", `document.body.innerText.includes(${JSON.stringify(ANSWER)})`);
		await sleep(3_000);
		assert.equal(await b.evaluate("read"), 0, "a typed message's answer is not read");

		await press("the microphone", one(TALK));
		await waitFor("the warning", there(DETAILS));
		assert.match(await textOf(DETAILS), /sent by itself after a pause.*run commands/);
		assert.equal(await b.evaluate("asked"), 0, "no microphone before he agrees");
		await press("Start talking", named("Start talking"), 2);
		await live("listening");
		assert.equal(await b.evaluate("isOpen()"), true, "the double click left it on");
		const before = await answers(sessions.notes);
		await b.evaluate(`speak("${said}")`);
		await live("speaking");
		await live("listening");
		assert.equal(await answers(sessions.notes), before + 1, "one message, one answer");
		assert.match(await b.evaluate<string>("document.body.innerText"), /check the build/i);
		await press("the microphone", one(TALK), 2);
		await waitFor("the end", `!(${there("[data-live]")})`);
		await sleep(1_000);
		assert.deepEqual(await b.evaluate("[isOpen(), document.querySelector('[data-live]')]"), [false, null]);

		await press("the microphone again", one(TALK), 2);
		await sleep(1_000);
		assert.equal(await b.evaluate(there(DETAILS)), false, "warned there already");
		assert.equal(await b.evaluate(there("[data-live]")), true, "the double click that started it left it on");
		await live("listening");
		await press("the end", one(TALK));
		await waitFor("the end", `!(${there("[data-live]")})`);
		await open(path(sessions.ideas));
		await press("the microphone in the next session", one(TALK));
		await waitFor("the warning there", there(DETAILS));
		assert.match(await textOf(DETAILS), /sent by itself after a pause/);
		quiet();
	},
);

it("reads an answer while it is written, and to its end when a subagent's report comes", cases, async () => {
	const { browser: b } = p;
	const { jobs } = sessions;
	await speaks("en");
	await b.size(DESKTOP);
	await open(path(jobs));
	await press("the microphone", one(TALK));
	await press("Start talking", named("Start talking"));
	await live("listening");
	assert.equal((await settingsNow()).answers, "spoken");
	await b.evaluate(`speak("${said}")`);
	await waitFor("the first sentence", "sounds > 0");
	assert.equal(await answers(jobs), 0, "heard before the answer is finished");
	while ((await answers(jobs)) === 0) await sleep(50);
	const heard = await b.evaluate<number>("sounds");
	const count = ready(LONG, "en", true).length;
	assert.ok(heard < count - 2, `${heard} of ${count}: some are still to be made`);
	await asServer(async (ctx) => {
		const author = { kind: "subagent", conversation: ROOT_MAIN, name: "helper", outcome: "answered" } as const;
		await (await ctx.get(SessionControl, { session: jobs })).send(
			{ text: "I am done.", author, requestId: "report" } as never,
			ctx,
		);
	});
	while ((await answers(jobs)) === 1) await sleep(50);
	await live("listening");
	assert.equal(await b.evaluate("sounds"), count, "each sentence once, and not the answer to the report");
	await press("the end", one(TALK));
	quiet();
});

it("reads the first sentence after a broken stream left no text", cases, async () => {
	const { browser: b } = p;
	const { broken } = sessions;
	await speaks("en");
	await b.size(DESKTOP);
	await talks(broken);
	await b.evaluate(`speak("${said}")`);
	await waitFor("the interrupted sentence", "sounds > 0");
	assert.equal(await answers(broken), 0);
	await waitFor("the new answer", `document.body.innerText.includes(${JSON.stringify(ANSWER)})`);
	await live("listening");
	assert.equal(await answers(broken), 1);
	assert.equal(await b.evaluate("sounds"), 3, "the interrupted sentence and both sentences of the new answer");
	await press("the end", one(TALK));
	quiet();
});

const STOP = "[data-stop-reading]";
const FOCUS = "document.activeElement.outerHTML.slice(0, 150)";
const isRead = `getComputedStyle(${one(STOP)}).opacity === "1"`;
/** Presses at `at` as this size does, `held` ms long. */
async function pressAt(size: string, at: { x: number; y: number }, held: number, count = 1): Promise<void> {
	const { browser: b } = p;
	const mouse = { ...at, button: "left", clickCount: count };
	if (size === "380") await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
	else await b.call("Input.dispatchMouseEvent", { type: "mousePressed", ...mouse, buttons: 1 });
	await sleep(held);
	if (size === "380") await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	else await b.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse, buttons: 0 });
}
const middle = (selector: string) =>
	p.browser.evaluate<{ x: number; y: number }>(
		`(() => { const r = ${one(selector)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
	);
/** Opens the session and starts a talk there, whether it was warned of before or not. */
async function talks(session: SessionId): Promise<void> {
	await open(path(session));
	await press("the microphone", one(TALK));
	await waitFor("the warning or the talk", `${there(DETAILS)} || ${there("[data-live]")}`);
	if (await p.browser.evaluate(there(DETAILS))) await press("Start talking", named("Start talking"));
	await live("listening");
}

for (const [size, viewport] of SIZES)
	for (const when of ["stop", "rest"] as const)
		it(
			`stops the reading and talks on, ${size}, ${when === "stop" ? "while the answer is written" : "once it is written"}`,
			cases,
			async () => {
				const { browser: b } = p;
				const session = sessions[when];
				await speaks("en");
				await b.size(viewport);
				await talks(session);
				assert.equal(await b.evaluate(isRead), false, "not before it reads");
				const microphone = await middle(TALK);
				for (const [held, times] of size === "380"
					? ([
							[50, 1],
							[100, 1],
							[200, 1],
							[50, 2],
						] as const)
					: ([
							[50, 2],
							[50, 1],
						] as const)) {
					const what = `held ${held} ms, ${times} times`;
					const [had, before] = [await answers(session), await b.evaluate<number>("sounds")];
					await b.evaluate(`speak("${said}")`);
					await waitFor("the reading", `sounds > ${before} && ${isRead}`);
					if (when === "rest") while ((await answers(session)) === had) await sleep(50);
					else assert.equal(await answers(session), had, "it is still written");
					assert.equal(await b.evaluate(isRead), true);
					assert.deepEqual(await middle(TALK), microphone, "the button that ends the talk didn't move");
					if (held === 100 || times === 2) await shot(`stop-reading-${when}-${size}`);
					const at = await middle(STOP);
					const focus = await b.evaluate(FOCUS);
					for (let count = 1; count <= times; count++) {
						if (count > 1) await sleep(150);
						await pressAt(size, at, held, count);
					}
					await waitFor(`${what}: no reading`, `!(${isRead})`);
					const heard = await b.evaluate<number>("sounds");
					while ((await answers(session)) === had) await sleep(50);
					await live("listening");
					await sleep(1_500);
					assert.equal(await b.evaluate("sounds"), heard, `${what}: nothing more of it is read`);
					assert.deepEqual(
						await b.evaluate(`[isOpen(), ${there("[data-live]")}, ${there(DETAILS)}]`),
						[true, true, false],
						what,
					);
					assert.equal(await b.evaluate(FOCUS), focus, `${what}: nothing behind it took the press`);
					assert.deepEqual(await middle(TALK), microphone);
				}
				await press("the end", one(TALK));
				await waitFor("the end", `!(${there("[data-live]")})`);
				assert.equal(await b.evaluate(there(STOP)), false);
				quiet();
			},
		);

for (const stops of [false, true])
	it(
		`reads ${stops ? "the next answer after a decision card he answers, though he stops this one" : "on over a decision card he answers by touch, and then the next answer"}`,
		{ ...cases, skip: skip || (INBOX ? false : "needs INBOX") },
		async () => {
			const { browser: b } = p;
			const session = stops ? sessions.cardStop : sessions.card;
			await speaks("en");
			await b.size(SIZES[1][1]);
			await open(path(session));
			await press("the microphone", one(TALK));
			await press("Start talking", named("Start talking"));
			await live("listening");
			assert.equal((await settingsNow()).answers, "spoken");
			await b.evaluate(`speak("${said}")`);
			await waitFor("the first sentence", "sounds > 0");
			for (const find of [named("Yes"), `[...document.querySelectorAll("[data-action] button")].at(-1)`]) {
				const at = await b.evaluate<{ x: number; y: number }>(`(() => { const e = ${find};
				e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
				await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
				await sleep(100);
				await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				await sleep(800);
			}
			await waitFor("the card's answer", "document.body.innerText.includes('Answer to the decision card')");
			const count = ready(LONG, "en", true).length;
			assert.ok((await b.evaluate<number>("sounds")) < count, "it came into the reading");
			if (stops) {
				await pressAt("380", await middle(STOP), 100);
				await waitFor("no reading", `!(${isRead})`);
			}
			const heard = await b.evaluate<number>("sounds");
			while ((await answers(session)) < 2) await sleep(50);
			// He is listened to already when he stopped it: the next one is still to come.
			await waitFor("the next answer", `sounds > ${stops ? heard : count}`);
			await live("listening");
			const both = (stops ? heard : count) + ready(ANSWER, "en", true).length;
			assert.equal(await b.evaluate("sounds"), both, "each sentence that wasn't stopped, once");
			await press("the end", one(TALK));
			quiet();
		},
	);

it("keeps a stopped answer silent when he speaks again while it is written, and reads the next", cases, async () => {
	const { browser: b } = p;
	await speaks("en");
	await b.size(DESKTOP);
	await talks(sessions.again);
	await b.evaluate(`speak("${said}")`);
	await waitFor("the reading", isRead);
	await pressAt("1280", await middle(STOP), 50);
	await waitFor("no reading", `!(${isRead})`);
	const heard = await b.evaluate<number>("sounds");
	await b.evaluate(`speak("${said}")`);
	await waitFor("his words sent", "document.querySelectorAll('[data-transcript-user=own]').length === 2");
	while ((await answers(sessions.again)) < 2) await sleep(50);
	await waitFor("the next answer", `sounds > ${heard}`);
	await live("listening");
	assert.equal(await b.evaluate("sounds"), heard + ready(ANSWER, "en", true).length);
	await press("the end", one(TALK));
	quiet();
});

for (const by of ["key", "mouse"] as const)
	it(`shows the warning when it is started from Cmd+K, by ${by}`, cases, async () => {
		const { browser: b } = p;
		const key = async (name: string, code: string, windowsVirtualKeyCode: number, more: object = {}) => {
			const pressed = { key: name, code, windowsVirtualKeyCode, ...more };
			await b.call("Input.dispatchKeyEvent", { type: name === "Enter" ? "keyDown" : "rawKeyDown", ...pressed });
			await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...pressed });
		};
		await speaks("en");
		await b.size(DESKTOP);
		await open(path(by === "key" ? sessions.menuKey : sessions.menuMouse));
		await waitFor("the message box", `${there(FIELD)} && ${there(TALK)}`);
		if (by === "key") await b.evaluate(`${one(FIELD)}.focus()`);
		await key("k", "KeyK", 75, { modifiers: 4 });
		await waitFor("the menu", there("[data-command-menu]"));
		await b.call("Input.insertText", { text: "talk live" });
		const row =
			"[...document.querySelectorAll('[role=option]')].find((one) => /end Talk live/.test(one.textContent))";
		await waitFor("the command", `${row} && document.querySelectorAll('[role=option]')[0] === ${row}`);
		if (by === "key") await key("Enter", "Enter", 13, { text: "\r" });
		else await press("the command", row);
		await waitFor("no menu", `!(${there("[data-command-menu]")})`);
		await sleep(1_500);
		assert.deepEqual(await b.evaluate(`[isOpen(), ${there(DETAILS)}]`), [false, true]);
		await key("Escape", "Escape", 27);
		await waitFor("no warning", `!(${there(DETAILS)})`);
		quiet();
	});

for (const [size, viewport] of SIZES)
	for (const way of ["menu", "key", "button", "recording"] as const)
		it(`takes no key or press left over from opening the warning for a yes, by ${way}, ${size}`, cases, async () => {
			const { browser: b } = p;
			const KEYS = {
				Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
				Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " },
				Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
				K: { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 4 },
				E: { key: "e", code: "KeyE", windowsVirtualKeyCode: 69, modifiers: 4 | 8 },
			};
			const down = (key: keyof typeof KEYS, autoRepeat = false) =>
				b.call("Input.dispatchKeyEvent", {
					type: "text" in KEYS[key] ? "keyDown" : "rawKeyDown",
					...KEYS[key],
					autoRepeat,
				});
			const up = (key: keyof typeof KEYS) => b.call("Input.dispatchKeyEvent", { type: "keyUp", ...KEYS[key] });
			const tap = async (key: keyof typeof KEYS) => {
				await down(key);
				await up(key);
			};
			const repeats = async (key: keyof typeof KEYS) => {
				await sleep(500);
				for (let at = 0; at < 15; at++) {
					await down(key, true);
					await sleep(40);
				}
				await up(key);
			};
			const start = named("Start talking");
			const isFocused = `document.activeElement === ${start}`;
			await speaks("en");
			await b.size(viewport);
			machine.noLive = way === "recording";
			const wrong: string[] = [];
			try {
				for (const [by, how] of [
					["Enter", "twice"],
					["Enter", "held"],
					["Space", "twice"],
					["Space", "held"],
					["pointer", "twice"],
					["pointer", "held"],
				] as const) {
					await open(path(sessions.accept));
					await b.evaluate(
						"Object.keys(localStorage).filter((key) => /voice-(told|warned)/.test(key)).forEach((key) => localStorage.removeItem(key))",
					);
					await open(path(sessions.accept));
					await waitFor("the message box", `${there(FIELD)} && ${there(TALK)}`);
					await b.evaluate(`${one(way === "menu" || way === "key" ? FIELD : TALK)}.focus()`);
					if (way === "menu") {
						await tap("K");
						await waitFor("the menu", there("[data-command-menu]"));
						await b.call("Input.insertText", { text: "talk live" });
						await waitFor(
							"the command",
							"/end Talk live/.test(document.querySelector('[role=option]')?.textContent ?? '')",
						);
					}
					const opens = way === "menu" ? "Enter" : way === "key" ? "E" : by === "Space" ? "Space" : "Enter";
					await down(opens);
					if (how === "held" && by === "Enter" && opens === "Enter") await repeats(opens);
					else {
						await up(opens);
						await waitFor("the warning", start);
						await sleep(200);
						if (by === "pointer") {
							const at = await b.evaluate<{ x: number; y: number }>(
								`(() => { const r = ${start}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
							);
							await pressAt(size, at, how === "held" ? 700 : 50);
						} else if (how === "held") {
							await down(by);
							await repeats(by);
						} else await tap(by);
					}
					await sleep(800);
					const now = await b.evaluate<boolean[]>(`[isOpen(), ${there(DETAILS)}, ${isFocused}]`);
					if (String(now) !== "false,true,false") {
						wrong.push(`${by} ${how}: ${now}`);
						continue;
					}
					if (by === "pointer") await press("Start talking", start);
					else {
						for (let at = 0; at < 5 && !(await b.evaluate(isFocused)); at++) await tap("Tab");
						await tap(by);
					}
					await waitFor(`the talk, by ${by}`, "isOpen()");
				}
			} finally {
				machine.noLive = false;
			}
			assert.deepEqual(wrong, [], "[microphone open, warning there, focus on Start talking]");
			quiet();
		});

it("starts and ends by its key, warned first, and not while an input method composes", cases, async () => {
	const { browser: b } = p;
	const key = async (more: object = {}) => {
		const pressed = { modifiers: 4 | 8, key: "e", code: "KeyE", windowsVirtualKeyCode: 69, ...more };
		await b.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...pressed });
		await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...pressed });
	};
	const now = () => b.evaluate(`[isOpen(), ${there("[data-live]")}, ${there(DETAILS)}]`);
	const composes = async (text: string) =>
		b.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
	const off = `!(${there("[data-live]")}) && !isOpen()`;
	await speaks("en");
	await b.size(DESKTOP);
	await open(path(sessions.key));
	await waitFor("the message box", `${there(FIELD)} && ${there(TALK)}`);
	await b.evaluate(`document.querySelector(${JSON.stringify(FIELD)}).focus()`);
	assert.match(await b.evaluate<string>(`${one(TALK)}.title`), /⇧⌘E/);

	await composes("đ");
	await key();
	await sleep(500);
	assert.deepEqual(await now(), [false, false, false], "composing");
	await composes("");
	await key();
	await waitFor("the warning", there(DETAILS));
	await sleep(700);
	await key();
	await sleep(500);
	assert.deepEqual(await now(), [false, false, true], "the key is no yes to the warning");
	await press("Start talking", named("Start talking"));
	await live("listening");
	await sleep(700);

	await b.evaluate(`document.querySelector(${JSON.stringify(FIELD)}).focus()`);
	await composes("đ");
	await key();
	await sleep(500);
	assert.deepEqual(await now(), [true, true, false], "composing in a talk");
	await composes("");
	await key();
	await waitFor("the end", off);
	await key();
	await sleep(700);
	assert.deepEqual(await now(), [false, false, false], "a second press right after the first");
	await b.evaluate("document.activeElement.blur()");
	await key();
	await live("listening");
	await key({ autoRepeat: true });
	await sleep(700);
	await key({ autoRepeat: true });
	await sleep(500);
	assert.deepEqual(await now(), [true, true, false], "held");
	await key();
	await waitFor("the end", off);
	quiet();
});

it("loses a press that comes as the reading ends by itself", cases, async () => {
	const { browser: b } = p;
	await speaks("en");
	for (const [size, viewport] of SIZES) {
		await b.size(viewport);
		await talks(sessions.gone);
		for (const late of [0, 150]) {
			const before = await b.evaluate<number>("sounds");
			await b.evaluate(`speak("${said}")`);
			await waitFor("the reading", `sounds > ${before} && ${isRead}`);
			const at = await middle(STOP);
			const focus = await b.evaluate(FOCUS);
			await waitFor("the end of the reading", `!(${isRead})`);
			await sleep(late);
			await pressAt(size, at, 100);
			await sleep(1_000);
			const now = await b.evaluate(`[isOpen(), ${there("[data-live]")}, ${there(DETAILS)}, ${FOCUS}]`);
			assert.deepEqual(now, [true, true, false, focus], `${size}, ${late} ms late`);
		}
		await press("the end", one(TALK));
		await waitFor("the end", `!(${there("[data-live]")})`);
	}
	quiet();
});

for (const kind of ["live", "recording"] as const)
	it(`lets the second press on Start talking reach nothing behind it (${kind})`, cases, async () => {
		const { browser: b } = p;
		await speaks("en");
		machine.noLive = kind === "recording";
		try {
			for (const [how, busy] of [
				["touch", 0],
				["mouse", 0],
				["mouse", 700],
			] as const) {
				const what = `${how}, the page busy for ${busy} ms`;
				await b.size(how === "touch" ? SIZES[1][1] : DESKTOP);
				await open(path(sessions[how]));
				// What was told on this device before, forgotten.
				await b.evaluate(
					"Object.keys(localStorage).filter((key) => /voice-(told|warned)/.test(key)).forEach((key) => localStorage.removeItem(key))",
				);
				await open(path(sessions[how]));
				await press("the microphone", one(TALK));
				await waitFor("the button", named("Start talking"));
				await sleep(700);
				// A button of the conversation, exactly under the one that starts.
				const at = await b.evaluate<{ x: number; y: number }>(`(() => {
				const r = ${named("Start talking")}.getBoundingClientRect(); const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
				const under = document.elementsFromPoint(at.x, at.y).find((e) => !e.closest("[data-voice-details]") && document.querySelector("#root, main, body > div").contains(e));
				const e = document.createElement("button"); e.id = "behind"; e.textContent = "Behind"; globalThis.hits = [];
				e.style.cssText = \`position: fixed; width: 120px; height: 44px; left: \${at.x - 60}px; top: \${at.y - 22}px\`;
				for (const type of ["pointerdown", "touchstart", "mousedown", "click"]) e.addEventListener(type, () => hits.push(type));
				under.append(e);
				if (${busy}) addEventListener("click", () => setTimeout(() => { const from = performance.now(); while (performance.now() - from < ${busy}); }), { capture: true, once: true });
				return at; })()`);
				const presses = async (count: number) => {
					const mouse = { ...at, button: "left", clickCount: count };
					if (how === "touch") await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
					else await b.call("Input.dispatchMouseEvent", { type: "mousePressed", ...mouse, buttons: 1 });
					await sleep(100);
					if (how === "touch") await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
					else await b.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse, buttons: 0 });
				};
				await presses(1);
				await sleep(250);
				await presses(2);
				const isOn = there(`[data-talk="${kind}"]`);
				await waitFor("it is on", isOn);
				await sleep(1_000);
				const top = `document.elementFromPoint(${at.x}, ${at.y})?.id`;
				assert.equal(await b.evaluate(top), "behind", `${what}: the button lies there once the box is closed`);
				assert.deepEqual(await b.evaluate("hits"), [], `${what}: the second press`);
				assert.equal(await b.evaluate(isOn), true, "it stays on");
				await presses(1);
				await sleep(300);
				const own =
					how === "touch"
						? ["pointerdown", "touchstart", "mousedown", "click"]
						: ["pointerdown", "mousedown", "click"];
				assert.deepEqual(await b.evaluate("hits"), own, `${what}: a press of its own, later`);
				await press("the end", one(kind === "live" ? TALK : '[data-voice] [aria-label="Discard"]'));
				await waitFor("the end", `!(${isOn})`);
			}
			quiet();
		} finally {
			machine.noLive = false;
		}
	});

it(
	"shows the microphone and the warning in an ordinary session, wide and on a phone, in Vietnamese",
	cases,
	async () => {
		await speaks("vi");
		for (const [size, viewport] of SIZES) {
			await p.browser.size(viewport);
			await open(path(sessions.ideas));
			await waitFor("the microphone", `${one(TALK)}?.ariaLabel === "Nói chuyện trực tiếp"`);
			await shot(`microphone-${size}-vi`);
			if (size === "380") {
				// What a finger hits, also beside what is drawn.
				const reach = (selector: string) =>
					p.browser.evaluate<{ left: number; right: number; up: number; down: number }>(`(() => {
					const e = document.querySelector(${JSON.stringify(selector)}); const r = e.getBoundingClientRect();
					const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
					const far = (dx, dy) => { let n = 0; while (n < 60 && e.contains(document.elementFromPoint(x + dx * (n + 1), y + dy * (n + 1)))) n++; return n; };
					return { left: far(-1, 0), right: far(1, 0), up: far(0, -1), down: far(0, 1) }; })()`);
				const mine = await reach(TALK);
				console.log(
					"a finger's reach from the middle:",
					JSON.stringify({ mine, send: await reach("[data-composer-send]") }),
				);
				assert.ok(mine.left + mine.right >= 43 && mine.up + mine.down >= 43, JSON.stringify(mine));
			}
			await press("the microphone", one(TALK));
			await waitFor("the warning", there(DETAILS));
			assert.match(await textOf(DETAILS), /Agent có thể làm theo ngay và chạy lệnh/);
			await shot(`warning-${size}-vi`);
		}
		quiet();
	},
);

it("has no microphone without a hearing engine, and the settings say why", cases, async () => {
	machine.platform = "linux";
	// The server tells what it found for some seconds without looking.
	await sleep(FOUND_KEEP_MS + 500);
	try {
		await p.browser.size(DESKTOP);
		await open(path(sessions.ideas));
		await waitFor("the message box", there(FIELD));
		await sleep(3_000);
		assert.equal(await p.browser.evaluate(there("[data-voice]")), false);
		await open(settingsPath);
		await waitFor(
			"the reason",
			"document.body.innerText.includes('Không có giọng nói ở đây: máy chạy Pi cần dùng macOS.')",
		);
		await shot("settings-no-engine-1280-vi");
	} finally {
		machine.platform = process.platform;
	}
	quiet();
});

it("says to update Bots first beside an old one", cases, async () => {
	await putBots(BOTS_OLD!);
	await p.server.apply(context);
	for (const [size, viewport] of SIZES) {
		await p.browser.size(viewport);
		await open(settingsPath);
		await waitFor("the reason", "document.body.innerText.includes('Hãy cập nhật Bots trước.')");
		await shot(`settings-old-bots-${size}-vi`);
	}
});
