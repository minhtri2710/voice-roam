// A small plugin in the place of Bots, for tests: it tells what `told` says. Written into a folder of the test's own.
import { copyFile, mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Voice = { listen: boolean; speak: boolean; language: "vi" | "en" };
export const told: { hex: boolean; places: { workspace: string; name: string; voice: Voice }[] } = {
	hex: false,
	places: [],
};
Object.assign(globalThis, { toldByBots: told });

const SERVER = `import { allow, constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { BotsVoice, BotsVoiceSettings } from "./bots.ts";
const all = { admit: () => constant(allow({})) };
const no = async () => { throw new Error("not in the stand-in"); };
export default defineFacet((host) => {
	const { toldByBots } = globalThis;
	host.serve(BotsVoiceSettings, () => ({ places: async () => ({ places: toldByBots.places }) }), all);
	host.serve(BotsVoice, (_params, _principal, _admitted, self) => ({
		hex: self.derive([self.writable(false)], ([hex]) => hex), check: no, transcribe: no, speak: no, download: no, setHearing: no,
		hearing: async () => ({ hex: toldByBots.hex, here: "ready", mayChange: true }),
	}), all);
});
`;

export async function standInBots(plugin: string): Promise<void> {
	await mkdir(plugin, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	await copyFile(join(ROOT, "takeover", "bots.ts"), join(plugin, "bots.ts"));
	const about = { name: "beowulf.bots", version: "0.0.1", title: "Bots", description: "A stand-in for a test." };
	await writeFile(join(plugin, "plugin.json"), JSON.stringify(about));
	await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "bots", private: true, type: "module" }));
	await writeFile(join(plugin, "server.ts"), SERVER);
}
