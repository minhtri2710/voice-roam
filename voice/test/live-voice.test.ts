// The live helper without its voice: it says so and speaks with no other.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { release, tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { putHelpers } from "../../test/helpers.ts";
import { LiveHelper } from "../live-helper.ts";
import { runHere, Speech } from "../speech.ts";

const MAC = process.platform === "darwin" ? { timeout: 90_000 } : { skip: "needs macOS" };

it("tells that a voice isn't installed, in place of any sound", MAC, async (test) => {
	const folder = await mkdtemp(join(tmpdir(), "voice-mute-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	await putHelpers(folder);
	const file = await new Speech({ platform: "darwin", release: release(), run: runHere }, folder).liveHelper("en");
	const helper = spawn(file, ["en_US", "Nobody", "vi_VN"], { stdio: ["pipe", "pipe", "ignore"] });
	test.after(() => helper.kill("SIGKILL"));
	const text = Buffer.from("1 Xin chào.");
	const head = Buffer.from([0x73, 0, 0, 0, 0]);
	head.writeUInt32LE(text.length, 1);
	helper.stdin.write(Buffer.concat([head, text]));
	let told = "";
	helper.stdout.setEncoding("utf8").on("data", (more: string) => {
		told += more;
	});
	while (!told.includes('"mute"')) await once(helper.stdout, "data");
	assert.doesNotMatch(told, /"sound"/);
});

it("answers nothing for such a sentence, and knows that the voice is missing", MAC, async (test) => {
	const folder = await mkdtemp(join(tmpdir(), "voice-mute-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	const file = join(folder, "helper");
	const script = `#!${process.execPath}
console.log('{"kind":"ready"}');
process.stdin.once("data", () => console.log('{"kind":"mute","id":1}'));
`;
	await writeFile(file, script, { mode: 0o755 });
	const helper = new LiveHelper(
		file,
		"vi",
		() => {},
		() => {},
	);
	test.after(() => helper.end());
	await helper.started();
	assert.equal(helper.hasVoice, true);
	assert.equal(await helper.say("Xin chào."), null);
	assert.equal(helper.hasVoice, false);
});
