// VieNeu on the server: who may fetch, remove and choose it.

import { join } from "node:path";
import {
	type Caller,
	type Ctx,
	callerKeyOf,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { voicePlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import type { Talks } from "../voice/talks.ts";
import { type Files, VieneuVoice } from "./contract.ts";
import { Vieneu } from "./engine.ts";
import { type Parts, partsFor, STAND_IN } from "./files.ts";
import { messages } from "./messages.ts";
import { FIRST, serveVieneuStore, VieneuStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
const SAMPLE = "Xin chào, đây là giọng đọc của tôi. Em vừa merge pull request, server chạy ổn rồi.";
type Refusal = "adminOnly" | "missing" | "noSpeaker" | "sampleFailed" | "sampleTalking" | "speakersFailed";
const refused = (text: string, key: Refusal) => invalid("args", `voice: ${text}`, { message: messages.message(key) });

/** Answers the one VieNeu of this server. */
export function serveVieneu(
	host: FacetHost<PiRoamPrincipal>,
	isAdmin: (caller: Caller, root: Call) => Promise<boolean>,
	talks: Talks,
): (cache: string) => Vieneu {
	serveVieneuStore(host);
	let made: Vieneu | undefined;
	const vieneuIn = (cache: string) => {
		made ??= new Vieneu(
			{
				platform: process.platform,
				get parts() {
					return (globalThis as { [STAND_IN]?: Parts })[STAND_IN] ?? partsFor(process.platform, process.arch);
				},
				fetch,
			},
			join(cache, `${voicePlugin.name}-vieneu`),
		);
		return made;
	};
	contribute(host, voicePlugin.id("vieneu-files"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive((live) => vieneuIn(runtime.value.cacheDir).open(live.abortSignal));
	});
	host.serve(
		VieneuVoice,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const key = callerKeyOf(caller);
			const talking = self.writable(talks.has(key));
			const runtime = self.registry(ServerRuntime);
			const vieneu = () => vieneuIn(runtime.value.cacheDir);
			const store = self.get(VieneuStore, {});
			const rows = self.liveQuery(store.chosen.now, {}, { first: 1 });
			const files = self.writable<Files | null>(null);
			self.onLive(async (ctx) => {
				const tell = () => files.set(vieneu().files);
				const stop = vieneu().listen(tell);
				const unfollow = talks.follow(key, (on) => talking.set(on));
				tell();
				try {
					await untilAborted(ctx);
				} finally {
					stop();
					unfollow();
				}
			});
			const asAdmin = <A>(ctx: Call, act: (root: Call) => Promise<A>) =>
				runtime.value.host.root(async (root) => {
					if (!(await isAdmin(caller, root))) throw refused("only an Admin of this Pi may do this", "adminOnly");
					return act(root);
				}, ctx);
			// The error itself may hold a path on the machine.
			const speakers = () =>
				vieneu()
					.speakers()
					.catch(() => {
						throw refused("no list of speakers", "speakersFailed");
					});
			const known = async (speaker: string) => {
				if (vieneu().files.state !== "ready") throw refused("VieNeu isn't here", "missing");
				if (!(await speakers()).some(({ id }) => id === speaker)) throw refused("no such speaker", "noSpeaker");
			};
			return {
				files: self.derive([files], ([now]) => now),
				on: self.derive([rows], ([{ rows }]) => (rows[0] ?? FIRST).on),
				speaker: self.derive([rows], ([{ rows }]) => (rows[0] ?? FIRST).speaker),
				talking: self.derive([talking], ([now]) => now),
				mine: (_args, ctx) =>
					runtime.value.host.root(
						async (root) => ({ mayChange: await isAdmin(caller, root), mb: vieneu().mb }),
						ctx,
					),
				fetch: (_args, ctx) =>
					asAdmin(ctx, async () => {
						void vieneu().fetch();
						return null;
					}),
				remove: (_args, ctx) =>
					asAdmin(ctx, async (root) => {
						await store.change({ on: false }, root);
						await vieneu().remove();
						return null;
					}),
				choose: ({ on }, ctx) =>
					asAdmin(ctx, async (root) => {
						if (on && vieneu().files.state !== "ready") throw refused("VieNeu isn't here", "missing");
						return store.change({ on }, root);
					}),
				speakers: (_args, ctx) =>
					runtime.value.host.root(
						// The program starts only for who may choose.
						async (root) => (vieneu().files.state === "ready" && (await isAdmin(caller, root)) ? speakers() : []),
						ctx,
					),
				setSpeaker: ({ speaker }, ctx) =>
					asAdmin(ctx, async (root) => {
						await known(speaker);
						return store.change({ speaker }, root);
					}),
				sample: ({ speaker }, ctx) =>
					asAdmin(ctx, async () => {
						const talk = new AbortController();
						const unfollow = talks.follow(key, (on) => on && talk.abort());
						const orTalk = () => {
							if (talk.signal.aborted) throw refused("no sample during a talk", "sampleTalking");
						};
						try {
							orTalk();
							await known(speaker);
							orTalk();
							const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, talk.signal]) : talk.signal;
							const sound = await vieneu().say(speaker, SAMPLE, signal).finally(orTalk);
							if (sound === undefined) throw refused("no sample", "sampleFailed");
							return sound;
						} finally {
							unfollow();
						}
					}),
			};
		},
		peopleOnly,
	);
	return vieneuIn;
}
