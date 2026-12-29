// A stand-in for VieNeu: a shell script that answers like it, and what it was given. Nothing is fetched and nothing sounds.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT as context, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { SettingsKind } from "../../contract.ts";
import { LiveVoice } from "../../voice/live-contract.ts";
import { type Content, type Parts, STAND_IN, VERSION } from "../files.ts";

/** `mode` beside it, if there: `fail` or `slow`. */
export const PROGRAM = `#!/bin/sh
here=$(dirname "$0")
mode=$(cat "$here/mode" 2>/dev/null)
if [ "$mode" = fail ]; then echo "some/path" >&2; exit 1; fi
if [ "$1" = voices ]; then cat "$here/assets/voices_v3_turbo.json"; exit; fi
if [ "$mode" = slow ]; then exec sleep 60; fi
echo "$*" > "$here/args"
env > "$here/env"
while [ $# -gt 0 ]; do
	case "$1" in -f) text=$2 ;; -o) sound=$2 ;; esac
	shift
done
cat "$text" > "$here/text"
cp "$here/assets/sound.wav" "$sound"
`;
export const SPEAKERS = JSON.stringify({
	presets: [
		{ id: "mai_anh", name: "Mai Anh", gender: "female", region: "Bắc", is_default: false },
		{ id: "hai_dang", name: "Hải Đăng", gender: "male", region: "Bắc", is_default: true },
		{ id: "ngoc_tran", name: "Ngọc Trân", gender: "female", region: "Trung", is_default: false },
	],
	custom: [],
});

export const contentOf = (all: string | Buffer): Content => ({
	bytes: Buffer.byteLength(all),
	sha256: createHash("sha256").update(all).digest("hex"),
});

/** A tenth of a second of silence. */
export function silence(): Buffer {
	const [rate, bytes] = [8_000, 1_600];
	const wav = Buffer.alloc(44 + bytes);
	wav.write("RIFF", 0);
	wav.writeUInt32LE(36 + bytes, 4);
	wav.write("WAVEfmt ", 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(rate, 24);
	wav.writeUInt32LE(rate * 2, 28);
	wav.writeUInt16LE(2, 32);
	wav.writeUInt16LE(16, 34);
	wav.write("data", 36);
	wav.writeUInt32LE(bytes, 40);
	return wav;
}

/** What the program's archive holds. */
export async function putProgram(home: string): Promise<void> {
	await mkdir(join(home, "assets"), { recursive: true });
	await writeFile(join(home, "vieneu"), PROGRAM, { mode: 0o755 });
	await writeFile(join(home, "assets/voices_v3_turbo.json"), SPEAKERS);
	await writeFile(join(home, "assets/sound.wav"), silence());
}

/**
 * All of it, where a server with this cache folder looks for it, and its checksums for the server. Answers where. It
 * speaks once they were compared: `setSpeaker`, `speakers` and `sample` wait for that.
 */
export async function putVieneu(cache: string): Promise<string> {
	const home = join(cache, "beowulf.voice-vieneu", VERSION);
	await putProgram(home);
	for (const name of ["models/sea_g2p.bin", "models/vieneu-tts-v3-turbo/gguf/vieneu-v3-turbo-q8_0.gguf"]) {
		await mkdir(dirname(join(home, name)), { recursive: true });
		await writeFile(join(home, name), "stand-in");
	}
	// Nothing listens there.
	const file = { url: "http://127.0.0.1:1/stand-in.tar.gz", ...contentOf("stand-in") };
	const program = { ...file, inside: contentOf(PROGRAM) };
	const parts: Parts = { program, model: file, words: file, speakers: contentOf(SPEAKERS) };
	Object.assign(globalThis, { [STAND_IN]: parts });
	return home;
}

/** The same on a page test's server. */
export async function putHere(): Promise<void> {
	await putVieneu((await caseServer().host.registry(ServerRuntime, context)).value.cacheDir);
}

let hangUp: (() => void) | undefined;
/** The page's owner talks live on another page, until `hangUpHere`. Needs macOS with its model for English speech. */
export async function talkHere(): Promise<void> {
	const { host, client } = caseServer();
	const who = await owner(caseServer(), context);
	const [workspace, thing, session] = await host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		const args = { workspace: pi, name: "Goat", input: {}, by: { kind: "person", person: who.person } };
		const made = await makeWorkspace(things, SessionWorkspace, args as never, ctx);
		const settings = await until(one.thing, (id) => id !== "", within("the settings", ctx));
		return [pi, settings as never, sessionOf(made.workspace)] as const;
	}, context);
	const begun = Promise.withResolvers<void>();
	const over = Promise.withResolvers<void>();
	hangUp = over.resolve;
	(await client(who, context))
		.root(async (ctx) => {
			await withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "edit")!.set(
				{ listen: true },
				ctx,
			);
			await (await ctx.get(LiveVoice, { session, tab: "other" })).begin({ names: [] }, ctx);
			begun.resolve();
			await over.promise;
		}, context)
		.catch(begun.reject);
	await begun.promise;
}
export async function hangUpHere(): Promise<void> {
	hangUp?.();
}
