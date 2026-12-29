// Whether VieNeu reads Vietnamese answers, and by which speaker, for the whole Pi. Server code of this plugin only: it
// checks no caller.
import {
	bool,
	type FacetHost,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

const Choice = obj({ on: bool(), speaker: str() });
/** One row, none before the first choice. */
const Chosen = voicePlugin.table("voice-vieneu", {
	version: 1,
	columns: { place: str(), on: bool(), speaker: str() },
	key: ["place"],
});
const PI = { place: "pi" } as const;
export const FIRST = { on: false, speaker: "" };

export const VieneuStore = voicePlugin.local("voice-vieneu-store", {
	version: 1,
	params: {},
	members: {
		chosen: queries(Choice, { now: obj({}) }),
		read: method(obj({}), Choice),
		change: method(obj({ on: opt(bool()), speaker: opt(str()) })),
	},
});

export function serveVieneuStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VieneuStore, (_params, self) => {
		const rows = self.table(Chosen);
		return {
			chosen: self.queries(
				rows,
				{ map: ({ on, speaker }) => ({ on, speaker }), reads: ["on", "speaker"] },
				{ now: (_args: Record<never, never>) => query(Chosen) },
			),
			read: (_args, ctx) =>
				self.tx(async (tx) => {
					const { on, speaker } = (await tx.get(rows, PI)) ?? FIRST;
					return { on, speaker };
				}, ctx),
			change: (next, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { ...FIRST, ...(await tx.get(rows, PI)), ...next, ...PI });
					return null;
				}, ctx),
		};
	});
}
