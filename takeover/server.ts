// Taking over from Bots: copies its voice settings into Voice's own, then remembers that Voice does speech now.
import {
	bool,
	type Caller,
	callerKeyOf,
	type FacetHost,
	idOf,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, makeThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SettingsKind } from "../contract.ts";
import { voicePlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { type Call, settingsAt, settingsRows } from "../src/places.ts";
import { HearingStore } from "../voice/store.ts";
import { BOTS, BotsVoice, BotsVoiceSettings } from "./bots.ts";
import { type BOTS_HERE, Takeover } from "./contract.ts";
import { messages } from "./messages.ts";

/** Bots answers at once where it can. Shorter than the 5 s after which Pi reports a wait for what isn't there. */
const LOOK_MS = 2_000;

/** One row, none before Voice took over. */
const Taken = voicePlugin.table("takeover", {
	version: 1,
	columns: { place: str(), taken: bool() },
	key: ["place"],
});
const TakeoverStore = voicePlugin.local("takeover-store", {
	version: 1,
	params: {},
	members: { taken: queries(bool(), { now: obj({}) }), take: method() },
});

type Place = {
	workspace: WorkspaceId;
	name: string;
	voice: { listen: boolean; speak: boolean; language: "vi" | "en" };
};

async function isAdmin(caller: Caller, root: Call): Promise<boolean> {
	const things = await root.get(Things, {});
	const pi = await things.pi({}, root);
	const answer = await things.answerOf({ workspace: pi, thing: pi, callerKey: callerKeyOf(caller) }, root);
	return answer?.ticks.includes("share") === true;
}

/** Writes them at the place itself, as this plugin: nobody gets a role there by it. Looks whether they hold there. */
async function copy({ workspace, voice }: Place, root: Call): Promise<void> {
	const own = (await settingsRows(workspace, root)).find(({ from }) => from === null);
	const thing = own && idOf(SettingsKind, own);
	if (thing === undefined)
		await makeThing(
			await root.get(Things, {}),
			SettingsKind,
			{ workspace, name: "Voice", input: voice, by: { kind: "plugin", plugin: voicePlugin.name } },
			root,
		);
	else {
		const edit = withTicks(await root.get(SettingsKind.contract, { workspace, thing }), "edit");
		if (edit === undefined) throw new Error("voice: the settings can't be changed");
		await edit.set(voice, root);
	}
	const { listen, speak, language } = await settingsAt(workspace, root);
	if (listen !== voice.listen || speak !== voice.speak || language !== voice.language)
		throw new Error("voice: other settings hold there");
}

export function serveTakeover(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TakeoverStore, (_params, self) => {
		const rows = self.table(Taken);
		return {
			taken: self.queries(
				rows,
				{ map: ({ taken }) => taken, reads: ["taken"] },
				{ now: (_args: Record<never, never>) => query(Taken) },
			),
			take: (ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { place: "pi", taken: true });
					return null;
				}, ctx),
		};
	});
	/** The takeover under way: a second press waits for its end. */
	let taking: Promise<{ failed: { workspace: WorkspaceId; name: string } | null }> | undefined;
	host.serve(
		Takeover,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const runtime = self.registry(ServerRuntime);
			const store = self.get(TakeoverStore, {});
			const hearing = self.get(HearingStore, {});
			const rows = self.liveQuery(store.taken.now, {}, { first: 1 });
			const isTaken = () => rows.value.rows[0] === true;
			/** Bots' settings; undefined where it can't tell them. */
			const settingsOf = (ctx: Call) =>
				ctx.get(BotsVoiceSettings, {}, { readyTimeout: LOOK_MS }).catch(() => {
					ctx.abortSignal?.throwIfAborted();
					return undefined;
				});
			const bots = async (ctx: Call): Promise<(typeof BOTS_HERE)[number]> => {
				const running = runtime.value.plugins.rows().applied().kinds.server ?? [];
				if (!running.some(({ name }) => name === BOTS)) return "none";
				return (await settingsOf(ctx)) === undefined ? "old" : "new";
			};
			const admin = (ctx: Call) => runtime.value.host.root((root) => isAdmin(caller, root), ctx);
			const takeNow = async (ctx: Call) => {
				const here = await bots(ctx);
				if (here !== "new")
					throw invalid("args", `voice: Bots is ${here}`, {
						message: messages.message(here === "none" ? "noBots" : "oldBots"),
					});
				// Asked as the caller: Bots tells people alone.
				const { places } = await (await ctx.get(BotsVoiceSettings, {})).places({}, ctx);
				const { hex } = await (await ctx.get(BotsVoice, {}, { readyTimeout: LOOK_MS })).hearing({}, ctx);
				return runtime.value.host.root(async (root) => {
					for (const place of places)
						try {
							await copy(place, root);
						} catch (error) {
							root.abortSignal?.throwIfAborted();
							console.error("voice: taking over the settings of a place:", error);
							return { failed: { workspace: place.workspace, name: place.name } };
						}
					await hearing.setHex({ hex }, root);
					await store.take(root);
					return { failed: null };
				}, ctx);
			};
			return {
				taken: self.derive(
					[rows],
					([
						{
							rows: [taken],
						},
					]) => taken ?? false,
				),
				look: async (_args, ctx) => ({ bots: await bots(ctx), mayTake: await admin(ctx) }),
				take: async (_args, ctx) => {
					if (!(await admin(ctx)))
						throw invalid("args", "voice: only an Admin of this Pi may do this", {
							message: messages.message("adminOnly"),
						});
					if (isTaken()) return { failed: null };
					taking ??= takeNow(ctx).finally(() => {
						taking = undefined;
					});
					return taking;
				},
			};
		},
		peopleOnly,
	);
}
