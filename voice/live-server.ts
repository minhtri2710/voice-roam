// The live mode on the server: who may use it, and one helper for each person at a time.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	callerKeyOf,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	untilAborted,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { peopleOnly } from "../src/people.ts";
import { settingsAt, silent } from "../src/places.ts";
import { isOurs } from "../takeover/here.ts";
import type { Vieneu } from "../vieneu/engine.ts";
import { FIRST, VieneuStore } from "../vieneu/store.ts";
import { type LIVE_ENDS, LiveVoice, LOST_MS } from "./live-contract.ts";
import { LiveHelper } from "./live-helper.ts";
import { messages } from "./messages.ts";
import type { Said, SaidWords } from "./said.ts";
import { type Speech, VoiceError } from "./speech.ts";
import { HearingStore } from "./store.ts";
import type { Talks } from "./talks.ts";
import { RATE, RECORDING_SECONDS, wavOf } from "./wav.ts";

/** As many pieces as Hex gets at most. */
const TURN_PIECES = RECORDING_SECONDS * 10;
/** A look at the settings and the right to send that takes longer ends the mode. */
const LOOK_MS = 5_000;
/** A sentence VieNeu needs longer for is read by macOS. */
const VIENEU_MS = 6_000;
type End = (typeof LIVE_ENDS)[number];

/** 16-bit sound as a recording for Hex: the last minute of it. */
function recordingOf(pieces: readonly Uint8Array[]): Uint8Array {
	const sound = Buffer.concat(pieces).subarray(-RECORDING_SECONDS * RATE * 2);
	return wavOf(Float32Array.from({ length: sound.length >> 1 }, (_, at) => sound.readInt16LE(at * 2) / 0x8000));
}
const isOver = () => invalid("args", "voice: the live mode is over", { message: messages.message("notWritten") });

/** Answers whether a person, by their caller key, talks live now. */
export function serveLiveVoice(
	host: FacetHost<PiRoamPrincipal>,
	speechIn: (cache: string) => Speech,
	vieneuIn: (cache: string) => Vieneu,
	said: SaidWords,
	talks: Talks,
): void {
	host.serve(
		LiveVoice,
		({ session }, principal, _admitted, self) => {
			const key = callerKeyOf(callerOfPrincipal(principal));
			const runtime = self.registry(ServerRuntime);
			const words = self.writable({ turn: 0, text: "" });
			const hearing = self.get(HearingStore, {});
			const vieneu = self.get(VieneuStore, {});
			/** Aborted once what is read or made now is to stop. */
			let reading = new AbortController();
			const hush = () => {
				reading.abort();
				reading = new AbortController();
			};
			/** VieNeu couldn't: macOS reads until the person's next message, so that the voices don't alternate. */
			let byMacos = false;
			const instead = self.writable<"macos" | "none" | null>(null);
			/** This turn's sound and the last one's, for Hex: in memory only, and none unless Hex is chosen. */
			let turn: Uint8Array[] | undefined;
			let last: Uint8Array[] = [];
			let saying: Said | undefined;
			/** What was said since it began, by turn, until it is sent. */
			const sayings = new Map<number, Said>();
			const ended = self.writable<End | null>(null);
			let helper: LiveHelper | undefined;
			let begun: symbol | undefined;
			/** The last `begin`, until an `end`: that one may come before it is let in. */
			let asked: symbol | undefined;
			const talking = self.writable(talks.has(key));
			let spoken: string | undefined;
			let looks: Promise<unknown> = Promise.resolve();
			let gone = false;
			let lost: ReturnType<typeof setTimeout> | undefined;
			const end = (why: End | null) => {
				begun = undefined;
				hush();
				byMacos = false;
				[turn, last] = [undefined, []];
				clearTimeout(lost);
				helper?.end();
				helper = undefined;
				talks.end(key, taken);
				if (gone) return;
				instead.set(null);
				// Ended from here, the words stay as told: the page puts them into the message box when it hears of the end.
				if (why !== null) ended.set(why);
				else words.set({ turn: 0, text: "" });
			};
			const taken = () => end("taken");
			const alive = () => {
				clearTimeout(lost);
				lost = setTimeout(() => end("lost"), LOST_MS);
			};
			const now = () => {
				if (helper === undefined) throw isOver();
				alive();
				return helper;
			};
			self.onLive(async (ctx) => {
				const stop = talks.follow(key, (on) => talking.set(on));
				try {
					await untilAborted(ctx);
				} finally {
					stop();
					gone = true;
					end(null);
				}
			});
			const voiceOf = async (root: Ctx<PiRoamPrincipal>) => {
				const { answer } = await root.get(SessionAccess, { session, callerKey: key });
				if (!answer.value?.ticks.includes("send")) throw invalid("args", "voice: there is no such session here");
				const settings = await settingsAt(session as unknown as WorkspaceId, root);
				return (await isOurs(runtime.value, root)) ? settings : silent(settings);
			};
			/** Looks anew, in the order asked, before anything is heard or told: it ends once the person may not talk here. */
			const allowed = () => {
				const mine = begun;
				const look = looks.then(async () => {
					if (mine === undefined || begun !== mine) throw isOver();
					const voice = await runtime.value.host
						.root(voiceOf, withAbortSignal(AbortSignal.timeout(LOOK_MS), BACKGROUND_CONTEXT))
						.catch(() => undefined);
					if (begun !== mine) throw isOver();
					if (voice?.listen && voice.language === spoken) return;
					end("off");
					throw isOver();
				});
				looks = look.catch(() => {});
				return look;
			};
			const read = async (text: string, { on, speaker }: typeof FIRST, signal: AbortSignal) => {
				if (on && !byMacos) {
					const own = await vieneuIn(runtime.value.cacheDir)
						.say(speaker, text, signal, VIENEU_MS)
						.catch(() => undefined);
					if (signal.aborted) return null;
					if (own !== undefined) return own;
					byMacos = true;
				}
				const voice = now();
				const sound = await voice.say(text);
				if (signal.aborted) return null;
				if (on) instead.set(voice.hasVoice ? "macos" : "none");
				// `instead` tells of a voice that is missing; null alone means that it isn't for the reader.
				if (sound === null && (!on || voice.hasVoice))
					throw invalid("args", "voice: there was no sound of it", { message: messages.message("notSpoken") });
				return sound;
			};
			return {
				words: self.derive([words], ([now]) => now),
				ended: self.derive([ended], ([now]) => now),
				talking: self.derive([talking], ([now]) => now),
				instead: self.derive([instead], ([now]) => now),
				can: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const { listen, language } = await voiceOf(root);
						return (
							listen && (await speechIn(runtime.value.cacheDir).found("canListen", language)).state === "ready"
						);
					}, ctx),
				begin: ({ names }, ctx) => {
					const mine = Symbol();
					asked = mine;
					return runtime.value.host.root(async (root) => {
						const { listen, language } = await voiceOf(root);
						if (!listen) throw invalid("args", "voice: voice is off", { message: messages.message("voiceOff") });
						if (gone || asked !== mine) throw isOver();
						end(null);
						talks.begin(key, taken);
						ended.set(null);
						sayings.clear();
						begun = mine;
						spoken = language;
						try {
							const file = await speechIn(runtime.value.cacheDir).liveHelper(language);
							if (begun !== mine) throw isOver();
							helper = new LiveHelper(
								file,
								language,
								(text) =>
									void allowed().then(
										() => words.set(text),
										() => {},
									),
								() => end("failed"),
							);
							alive();
							await helper.started();
							if (begun !== mine) throw isOver();
							if (names.length > 0) helper.names(names);
							if (await hearing.hex({}, root)) turn = [];
							return null;
						} catch (error) {
							if (begun === mine) end("failed");
							if (error instanceof VoiceError)
								throw invalid("args", `voice: ${error.message}`, { message: error.words });
							throw isOver();
						}
					}, ctx);
				},
				hear: async ({ audio }) => {
					await allowed();
					now().hear(audio);
					turn?.push(audio);
					if (turn !== undefined && turn.length > TURN_PIECES) turn.shift();
					return null;
				},
				close: async () => {
					await allowed();
					const closing = now().close();
					if (turn !== undefined) [last, turn] = [turn, []];
					const closed = await closing;
					await allowed();
					saying = said.add(key, session, closed.text);
					if (saying !== undefined) sayings.set(closed.turn, saying);
					return closed;
				},
				hex: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						await allowed();
						const { language } = await voiceOf(root);
						const [pieces, one] = [last, saying];
						last = [];
						if (pieces.length === 0 || !(await hearing.hex({}, root))) return null;
						const text = await speechIn(runtime.value.cacheDir)
							.transcribeByHex(language, recordingOf(pieces), ctx.abortSignal)
							.catch(() => undefined);
						await allowed();
						if (text !== undefined) said.heardAs(one, text);
						return text ?? null;
					}, ctx),
				sends: async ({ request, turns }) => {
					const theirs = turns.flatMap((turn) => sayings.get(turn) ?? []);
					for (const turn of turns) sayings.delete(turn);
					said.sends(key, session, request, theirs);
					byMacos = false;
					return null;
				},
				cards: async ({ entries }, ctx) => {
					await allowed();
					const caller = callerOfPrincipal(principal);
					if (caller.kind !== "person") return [];
					return runtime.value.host.root((root) => said.cards(key, caller.person, session, entries, root), ctx);
				},
				say: async ({ text, entry }, ctx) => {
					// Taken before any wait: a `quiet` that comes meanwhile is meant for this one too.
					const { signal } = reading;
					await allowed();
					const caller = callerOfPrincipal(principal);
					const choice = await runtime.value.host.root(async (root) => {
						const { answers, language } = await voiceOf(root);
						const isTheirs =
							answers === "every" ||
							(caller.kind === "person" &&
								(entry ?? 0) > 0 &&
								(await said.isAnswered(key, caller.person, session, { entry }, root)));
						if (!isTheirs) return undefined;
						return language === "vi" ? vieneu.read({}, root) : FIRST;
					}, ctx);
					return choice === undefined || signal.aborted ? null : read(text, choice, signal);
				},
				quiet: async () => {
					hush();
					now().quiet();
					return null;
				},
				end: async () => {
					asked = undefined;
					end(null);
					return null;
				},
			};
		},
		peopleOnly,
	);
}
