// Which of Voice and Bots does speech on this Pi. Server code of this plugin only: it checks no caller.
import {
	bool,
	type FacetHost,
	isChordError,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { voicePlugin } from "../plugin.ts";
import type { Call } from "../src/places.ts";
import { BOTS, BotsVoiceSettings } from "./bots.ts";
import type { BOTS_HERE } from "./contract.ts";

/** Bots answers at once where it can. Shorter than the 5 s after which Pi reports a wait for what isn't there. */
export const LOOK_MS = 2_000;

type Applied = ReturnType<ReturnType<ServerRuntime["plugins"]["rows"]>["applied"]>;

/** One row, none before Voice took over. */
const Taken = voicePlugin.table("takeover", {
	version: 1,
	columns: { place: str(), taken: bool() },
	key: ["place"],
});
const PI = { place: "pi" } as const;
export const TakeoverStore = voicePlugin.local("takeover-store", {
	version: 1,
	params: {},
	members: { taken: queries(bool(), { now: obj({}) }), isTaken: method(obj({}), bool()), take: method() },
});

export function serveTakeoverStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TakeoverStore, (_params, self) => {
		const rows = self.table(Taken);
		return {
			taken: self.queries(
				rows,
				{ map: ({ taken }) => taken, reads: ["taken"] },
				{ now: (_args: Record<never, never>) => query(Taken) },
			),
			isTaken: (_args, ctx) => self.tx(async (tx) => (await tx.get(rows, PI))?.taken ?? false, ctx),
			take: (ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { ...PI, taken: true });
					return null;
				}, ctx),
		};
	});
}

/** Whether no Bots runs, by the folders each part of this Pi runs. */
export const isAlone = ({ kinds }: Applied): boolean => !(kinds.server ?? []).some(({ name }) => name === BOTS);

export async function botsHere(runtime: ServerRuntime, ctx: Call): Promise<(typeof BOTS_HERE)[number]> {
	if (isAlone(runtime.plugins.rows().applied())) return "none";
	try {
		await ctx.get(BotsVoiceSettings, {}, { readyTimeout: LOOK_MS });
		return "new";
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		// It answers people alone: refusing the server, it is there.
		return isChordError(error) && error.code === "forbidden" ? "new" : "old";
	}
}

/** Voice does speech where there is no Bots, or once it has taken over from one that can step aside. */
export async function isOurs(runtime: ServerRuntime, root: Call): Promise<boolean> {
	if (await (await root.get(TakeoverStore, {})).isTaken({}, root)) return (await botsHere(runtime, root)) !== "old";
	return isAlone(runtime.plugins.rows().applied());
}
