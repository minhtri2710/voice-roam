// Fetching, checking, running and removing VieNeu, with a stand-in program and a server on this machine in place of the
// network. Nothing comes from outside.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { envOf, SPEAK_MS, Vieneu } from "../engine.ts";
import { type Parts, partsFor, VERSION } from "../files.ts";
import { contentOf, PROGRAM, putProgram, SPEAKERS, silence } from "./stand-in.node.ts";

const HERE = process.platform === "win32" ? { skip: "the stand-in is a shell script" } : {};
const TEXT = "Xin chào, đây là một câu bí mật.";
let folder: string;
let server: Server;
let origin: string;
let files: Map<string, Buffer>;
let asked: string[];
let program: Buffer;
/** The model stops halfway. */
let hangs: boolean;

before(async () => {
	const made = await mkdtemp(join(tmpdir(), "vieneu-archive-"));
	try {
		await putProgram(join(made, "vieneu-test"));
		execFileSync("/usr/bin/tar", ["-czf", join(made, "all.tar.gz"), "-C", made, "vieneu-test"], { timeout: 10_000 });
		program = await readFile(join(made, "all.tar.gz"));
	} finally {
		await rm(made, { recursive: true, force: true });
	}
	server = createServer((request, response) => {
		asked.push(request.url!);
		const file = files.get(request.url!);
		if (file === undefined) return response.writeHead(404).end();
		if (!hangs || request.url !== "/model.gguf") return response.end(file);
		response.write(file.subarray(0, 10));
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
	server.closeAllConnections();
	server.close();
});
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "vieneu-"));
	[asked, hangs] = [[], false];
	files = new Map([
		["/vieneu-test.tar.gz", program],
		["/model.gguf", randomBytes(3_000)],
		["/words.bin", randomBytes(2_000)],
	]);
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const part = (path: string) => ({ url: origin + path, ...contentOf(files.get(path)!) });
const parts = (): Parts => ({
	program: { ...part("/vieneu-test.tar.gz"), inside: contentOf(PROGRAM) },
	model: part("/model.gguf"),
	words: part("/words.bin"),
	speakers: contentOf(SPEAKERS),
});
const vieneu = (platform: string = process.platform) => new Vieneu({ platform, parts: parts(), fetch }, folder);
const home = () => join(folder, VERSION);
const left = () => readdir(folder);
async function fetched(platform?: string): Promise<Vieneu> {
	const one = vieneu(platform);
	await one.fetch();
	assert.deepEqual(one.files, { state: "ready", failure: null, left: true, progress: null });
	// No part of the real archive, so it wasn't kept.
	await writeFile(join(home(), "assets/sound.wav"), silence());
	return one;
}

it("knows a program with a whole checksum for five systems, and none for others", () => {
	const systems = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-x64"];
	for (const system of systems) {
		const all = partsFor(...(system.split("-") as [string, string]))!;
		for (const { bytes, sha256 } of [all.program.inside, all.speakers]) {
			assert.match(sha256, /^[0-9a-f]{64}$/);
			assert.ok(bytes > 200_000);
		}
		for (const { url, bytes, sha256 } of [all.program, all.model, all.words]) {
			assert.match(url, /^https:\/\/(github\.com|huggingface\.co)\//);
			assert.doesNotMatch(url, /latest|\/main\//, "a fixed version");
			assert.match(sha256, /^[0-9a-f]{64}$/);
			assert.ok(bytes > 1_000_000);
		}
	}
	assert.equal(partsFor("freebsd", "x64"), undefined);
	const none = new Vieneu({ platform: "freebsd", parts: undefined, fetch }, folder);
	assert.equal(none.files.state, "unavailable");
});

it(
	"fetches nothing by itself, then all three once, tells how far it is, and leaves only what is needed",
	HERE,
	async () => {
		const one = vieneu();
		await one.open(undefined);
		assert.equal(one.files.state, "absent");
		assert.equal(await one.say("", TEXT), undefined);
		assert.deepEqual(asked, []);
		const told: string[] = [];
		one.listen(() => told.push(one.files.progress?.part ?? one.files.state));
		await Promise.all([one.fetch(), one.fetch()]);
		assert.deepEqual(asked.sort(), ["/model.gguf", "/vieneu-test.tar.gz", "/words.bin"]);
		assert.deepEqual([...new Set(told)], ["program", "model", "words", "ready"]);
		assert.deepEqual(await left(), [VERSION]);
		assert.deepEqual((await readdir(home())).sort(), ["assets", "models", "vieneu"]);
		assert.deepEqual(await readdir(join(home(), "assets")), ["voices_v3_turbo.json"]);
	},
);

for (const path of ["/vieneu-test.tar.gz", "/model.gguf", "/words.bin"])
	it(`keeps nothing when ${path} has the right size but other bytes`, HERE, async () => {
		const one = vieneu();
		const other = Buffer.from(files.get(path)!);
		other[other.length - 1]! ^= 1;
		files.set(path, other);
		await one.fetch();
		assert.deepEqual(one.files, { state: "absent", failure: "changed", left: false, progress: null });
		assert.deepEqual(await left(), []);
	});

it("keeps nothing of a file that is too long, too short or missing, and says which it was", HERE, async () => {
	const good = files.get("/model.gguf")!;
	const one = vieneu();
	for (const [file, failure] of [
		[Buffer.concat([good, good]), "changed"],
		[good.subarray(1), "changed"],
		[undefined, "network"],
	] as const) {
		if (file === undefined) files.delete("/model.gguf");
		else files.set("/model.gguf", file);
		await one.fetch();
		assert.deepEqual(one.files, { state: "absent", failure, left: false, progress: null });
		assert.deepEqual(await left(), []);
	}
	files.set("/model.gguf", good);
	await one.fetch();
	assert.equal(one.files.state, "ready", "a later try is a new one");
});

it("stops what is being fetched, without an error, and leaves nothing", { ...HERE, timeout: 20_000 }, async () => {
	hangs = true;
	const one = vieneu();
	await one.open(undefined);
	const half = Promise.withResolvers<void>();
	one.listen(() => one.files.progress?.part === "model" && half.resolve());
	const over = one.fetch();
	await half.promise;
	await one.open(undefined);
	assert.equal((await left()).length, 1, "the clean-up leaves it alone");
	await one.remove();
	await over;
	assert.deepEqual(one.files, { state: "absent", failure: null, left: false, progress: null });
	assert.deepEqual(await left(), []);
});

it("is removed whole, and cleans up after a server that was cut off", HERE, async () => {
	const one = await fetched();
	await mkdir(join(folder, "vieneu-tmp-old"));
	await writeFile(join(folder, "vieneu-tmp-old", "answer.txt"), TEXT);
	await writeFile(join(folder, "other"), "not ours");
	await one.open(undefined);
	assert.deepEqual((await left()).sort(), [VERSION, "other"]);
	await mkdir(join(folder, "vieneu-tmp-new"));
	await one.open(undefined);
	assert.ok(existsSync(join(folder, "vieneu-tmp-new")), "begun since");
	await rm(join(folder, "vieneu-tmp-new"), { recursive: true });
	await rm(join(folder, "other"));
	await one.remove();
	assert.equal(one.files.state, "absent");
	assert.deepEqual(await left(), []);
});

it("goes on when a page that listens has just ended", HERE, async () => {
	const one = vieneu();
	let told = 0;
	one.listen(() => {
		throw new Error("ended");
	});
	one.listen(() => told++);
	await one.fetch();
	assert.deepEqual(one.files, { state: "ready", failure: null, left: true, progress: null });
	assert.ok(told > 0, "the others are told");
	const next = vieneu();
	next.listen(() => {
		throw new Error("ended");
	});
	told = 0;
	next.listen(() => told++);
	assert.equal(await next.check(), true);
	assert.ok(told > 0, "the others are told of a check too");
});

it("tells the speakers of the program", HERE, async () => {
	const speakers = await (await fetched()).speakers();
	assert.deepEqual(speakers[1], { id: "hai_dang", name: "Hải Đăng", male: true, region: "north", first: true });
	assert.deepEqual(
		speakers.map(({ region }) => region),
		["north", "north", "middle"],
	);
});

it("speaks: fixed arguments without the text, only three variables, and nothing left behind", HERE, async () => {
	const one = await fetched();
	process.env.VIENEU_CANARY = "secret";
	try {
		assert.deepEqual(Buffer.from((await one.say("mai_anh", TEXT))!), silence());
	} finally {
		delete process.env.VIENEU_CANARY;
	}
	const read = (name: string) => readFile(join(home(), name), "utf8");
	assert.equal(await read("text"), TEXT);
	const args = await read("args");
	assert.match(args, /^speak --model q8 -v mai_anh -f \/dev\/stdin -o \S+\n$/);
	assert.doesNotMatch(args, /auto-download|chào/);
	const names = (await read("env")).split("\n").map((line) => line.split("=")[0]!);
	// The shell of the stand-in and macOS add their own.
	const own = names.filter((name) => name !== "" && !/^(PWD|OLDPWD|SHLVL|_|__CF.*)$/.test(name));
	assert.deepEqual(own.sort(), ["HOME", "PATH", "TMPDIR"]);
	const windows = {
		SystemRoot: "C:\\Windows",
		USERPROFILE: "C:\\Users\\a",
		TEMP: "C:\\t",
		TMP: "C:\\t",
		OTHER: "secret",
	};
	const always = { HOME: "own", PATH: "/usr/bin:/bin", TMPDIR: "own" };
	for (const platform of ["darwin", "linux"]) assert.deepEqual(envOf(platform, "own", windows), always);
	const more = { SystemRoot: windows.SystemRoot, USERPROFILE: "own", TEMP: "own", TMP: "own" };
	assert.deepEqual(envOf("win32", "own", windows), { ...always, ...more });
	assert.deepEqual(envOf("win32", "own", {}), always, "only what is set");
	assert.deepEqual(await left(), [VERSION]);
	await one.say("", TEXT);
	assert.doesNotMatch(await read("args"), / -v /, "the program's own first choice");
});

it("answers nothing when it fails, is busy or is gone, for macOS to read", HERE, async () => {
	const one = await fetched();
	const three = await Promise.all([1, 2, 3].map(() => one.say("", TEXT)));
	assert.equal(three.filter((sound) => sound === undefined).length, 1, "two at once");
	await writeFile(join(home(), "mode"), "fail");
	assert.equal(await one.say("", TEXT), undefined);
	assert.deepEqual(await left(), [VERSION]);
	await rm(home(), { recursive: true });
	assert.equal(one.files.state, "absent", "a cache that was emptied");
	assert.equal(await one.say("", TEXT), undefined);
});

it(
	"is ended when it takes too long, and at once when nobody waits any more",
	{ ...HERE, timeout: 40_000 },
	async () => {
		const one = await fetched();
		await writeFile(join(home(), "mode"), "slow");
		const stop = new AbortController();
		const waiting = one.say("", TEXT, stop.signal);
		setTimeout(() => stop.abort(), 300);
		const from = performance.now();
		await assert.rejects(waiting);
		assert.ok(performance.now() - from < 5_000);
		const again = performance.now();
		assert.equal(await one.say("", TEXT), undefined);
		const took = performance.now() - again;
		assert.ok(took > SPEAK_MS - 500 && took < SPEAK_MS + 5_000, `${took} ms`);
		assert.deepEqual(await left(), [VERSION]);
		assert.ok(existsSync(home()));
	},
);

it(
	"has the text in a file on Linux and Windows, gone after an answer, a failure and an end",
	{ ...HERE, timeout: 20_000 },
	async () => {
		const one = await fetched("linux");
		assert.deepEqual(Buffer.from((await one.say("", TEXT))!), silence());
		assert.equal(await readFile(join(home(), "text"), "utf8"), TEXT);
		assert.match(await readFile(join(home(), "args"), "utf8"), / -f \S+vieneu-tmp-\w+\/answer\.txt /);
		assert.deepEqual(await left(), [VERSION]);
		await writeFile(join(home(), "mode"), "fail");
		assert.equal(await one.say("", TEXT), undefined);
		assert.deepEqual(await left(), [VERSION]);
		await writeFile(join(home(), "mode"), "slow");
		const stop = new AbortController();
		const waiting = one.say("", TEXT, stop.signal);
		setTimeout(() => stop.abort(), 300);
		await assert.rejects(waiting);
		assert.deepEqual(await left(), [VERSION]);
	},
);

it("compares its files once after a start before it speaks, and doesn't use a damaged one", HERE, async () => {
	await fetched();
	const good = vieneu();
	assert.equal(await good.say("", TEXT), undefined, "it doesn't wait");
	assert.equal(await good.check(), true);
	assert.deepEqual(Buffer.from((await good.say("", TEXT))!), silence());
	const model = join(home(), "models/vieneu-tts-v3-turbo/gguf/vieneu-v3-turbo-q8_0.gguf");
	const other = await readFile(model);
	other[100]! ^= 1;
	await writeFile(model, other);
	const next = vieneu();
	assert.deepEqual(await Promise.all([next.check(), next.check()]), [false, false]);
	assert.deepEqual(next.files, { state: "absent", failure: "changed", left: true, progress: null });
	assert.equal(await next.say("", TEXT), undefined);
	await assert.rejects(next.speakers());
	await next.fetch();
	assert.equal(next.files.state, "ready", "fetched anew");
});

it("ends what is being spoken when it is removed, and waits for its end", { ...HERE, timeout: 20_000 }, async () => {
	const one = await fetched();
	await one.open(undefined);
	await writeFile(join(home(), "mode"), "slow");
	const waiting = one.say("", TEXT);
	while ((await left()).length < 2) await new Promise((done) => setTimeout(done, 20));
	await one.open(undefined);
	assert.equal((await left()).length, 2, "the clean-up leaves it alone");
	const from = performance.now();
	const removed = one.remove();
	assert.equal(await one.say("", TEXT), undefined);
	await removed;
	assert.ok(performance.now() - from < 5_000);
	assert.deepEqual(await left(), []);
	assert.equal(await waiting, undefined, "macOS reads it");
	await one.fetch();
	assert.equal(one.files.state, "ready", "and can come back");
});

const NO_ROOT = process.getuid?.() === 0 ? { skip: "root may delete anything" } : HERE;
it("says when something is left after a removal, and removes it later", NO_ROOT, async () => {
	const one = await fetched();
	await chmod(home(), 0o500);
	try {
		await one.remove();
		assert.deepEqual(one.files, { state: "absent", failure: "left", left: true, progress: null });
	} finally {
		await chmod(home(), 0o700);
	}
	await one.remove();
	assert.deepEqual([one.files.failure, one.files.left], [null, false]);
});
