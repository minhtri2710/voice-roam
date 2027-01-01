// Compile outside the timed tests. Speech keys each binary by its Swift source, also across releases of Bots.
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { release, tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import * as voice from "../voice/speech.ts";

let made: string | undefined;
export async function globalSetup() {
	if (process.platform !== "darwin") return;
	const folder = await mkdtemp(join(tmpdir(), "voice-helpers-"));
	made = folder;
	process.env.VOICE_TEST_HELPERS = folder;
	const compile = async ({ Speech, runHere }: typeof voice) => {
		const speech = new Speech({ platform: process.platform, release: release(), run: runHere }, folder);
		await speech.liveHelper("en");
	};
	await compile(voice);
	const { PI_ROAM_BROWSER_TESTS, BOTS_OLD, BOTS_NEW } = process.env;
	if (PI_ROAM_BROWSER_TESTS === "1" && BOTS_OLD && BOTS_NEW) {
		for (const root of [BOTS_OLD, BOTS_NEW]) await compile(await import(join(root, "voice/speech.ts")));
	}
	console.log("Speech helpers in fresh cache:", await readdir(folder));
}

export async function globalTeardown() {
	if (made) await rm(made, { recursive: true, force: true });
}

export async function putHelpers(folder: string) {
	const source = process.env.VOICE_TEST_HELPERS;
	if (source) await cp(source, folder, { recursive: true });
}

export async function prepare(server: TestServer, bots = false) {
	const { cacheDir } = (await server.host.registry(ServerRuntime, context)).value;
	await putHelpers(join(cacheDir, "beowulf.voice-files"));
	if (bots) await putHelpers(join(cacheDir, "beowulf.bots-voice"));
}
