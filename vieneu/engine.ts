// VieNeu on this machine: fetched and checked, removed, and asked to speak. It is started by its whole path with fixed
// arguments, never a shell, and gets no text as an argument. What it prints as errors is dropped: it may hold paths.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { FAILURES, Files, Speaker } from "./contract.ts";
import { type Content, type Part, type Parts, VERSION } from "./files.ts";

/** Slower than this, macOS reads. */
export const SPEAK_MS = 15_000;
/** Each takes 0.75 GB of memory. */
const AT_ONCE = 2;
const FETCH_MS = 60 * 60_000;
const START_MS = 20_000;
const MB = 1_000_000;
const TEMPORARY = "vieneu-tmp-";
const MODEL = "models/vieneu-tts-v3-turbo/gguf/vieneu-v3-turbo-q8_0.gguf";
const WORDS = "models/sea_g2p.bin";
const SPEAKERS = "assets/voices_v3_turbo.json";
const REGIONS: Readonly<Record<string, Speaker["region"]>> = { Bắc: "north", Trung: "middle", Nam: "south" };

/** The machine: a test gives its own. */
export type Place = { readonly platform: string; readonly parts: Parts | undefined; readonly fetch: typeof fetch };
type Why = (typeof FAILURES)[number];
type Run = {
	readonly platform: string;
	readonly folder: string;
	readonly timeoutMs: number;
	readonly text?: string | undefined;
	readonly signals: readonly (AbortSignal | undefined)[];
};
type Printed = {
	readonly presets: readonly { id: string; name: string; gender: string; region: string; is_default: boolean }[];
};

class Failure extends Error {
	readonly why: Why;

	constructor(why: Why) {
		super(`VieNeu: ${why}`);
		this.why = why;
	}
}
const failed = (why: Why) => () => {
	throw new Failure(why);
};
const anyOf = (signals: readonly (AbortSignal | undefined)[]) =>
	AbortSignal.any(signals.filter((one) => one !== undefined));

/** All a program is told of this machine. Windows' own parts need a few names more. */
export function envOf(platform: string, folder: string, here: NodeJS.ProcessEnv = process.env): Record<string, string> {
	const env: Record<string, string> = { HOME: folder, PATH: "/usr/bin:/bin", TMPDIR: folder };
	if (platform !== "win32") return env;
	for (const name of ["SystemRoot", "USERPROFILE", "TEMP", "TMP"]) {
		const value = here[name];
		if (value !== undefined) env[name] = name === "SystemRoot" ? value : folder;
	}
	return env;
}

/** What it printed. Fails when it does, or is ended. */
function run(
	file: string,
	args: readonly string[],
	{ platform, folder, timeoutMs, text, signals }: Run,
): Promise<string> {
	const { promise, resolve, reject } = Promise.withResolvers<string>();
	const child = spawn(file, args, {
		cwd: folder,
		env: envOf(platform, folder),
		stdio: ["pipe", "pipe", "ignore"],
		windowsHide: true,
		killSignal: "SIGKILL",
		signal: anyOf([AbortSignal.timeout(timeoutMs), ...signals]),
	});
	let printed = "";
	child.stdout.setEncoding("utf8").on("data", (more: string) => {
		printed += more;
	});
	// Ended from here, it may still write for a moment: its folder is removed only once it is gone.
	child.on("error", (error) => (child.pid === undefined ? reject(error) : child.once("exit", () => reject(error))));
	child.on("close", (code) => (code === 0 ? resolve(printed) : reject(new Error(`it ended with ${code}`))));
	// It may end before it has read all.
	child.stdin.on("error", () => {});
	child.stdin.end(text);
	return promise;
}

export class Vieneu {
	readonly #place: Place;
	/** Its own: one folder for the version, and a temporary one for each call. */
	readonly #folder: string;
	readonly #home: string;
	readonly #program: string;
	readonly #listeners = new Set<() => void>();
	#live: AbortSignal | undefined;
	#failure: Why | null = null;
	#progress: Files["progress"] = null;
	#fetching: { readonly stop: AbortController; readonly over: Promise<void> } | undefined;
	#speakers: Promise<Speaker[]> | undefined;
	#speaking = 0;
	/** What a server that was cut off left behind. */
	#leftovers: Promise<string[]> | undefined;
	/** Whether its files are what this version knows; undefined until they were compared. */
	#isWhole: boolean | undefined;
	#checking: Promise<void> | undefined;
	#removing: Promise<void> | undefined;
	/** Ends what runs, for a removal. */
	#stop = new AbortController();
	readonly #running = new Set<Promise<unknown>>();

	constructor(place: Place, folder: string) {
		this.#place = place;
		this.#folder = folder;
		this.#home = join(folder, VERSION);
		this.#program = place.platform === "win32" ? "vieneu.exe" : "vieneu";
	}

	/** Removes what a server that was cut off left behind. All it does ends with `live`. */
	async open(live: AbortSignal | undefined): Promise<void> {
		this.#live = live;
		// Called again, it leaves alone what was begun since.
		this.#leftovers ??= readdir(this.#folder).catch(() => []);
		for (const name of await this.#leftovers)
			if (name.startsWith(TEMPORARY))
				await rm(join(this.#folder, name), { recursive: true, force: true }).catch(() => {});
		// Nobody waits for it: it reads all of the files.
		void this.check();
	}

	/** Calls `tell` at each change of `files`, until the answer is called. */
	listen(tell: () => void): () => void {
		this.#listeners.add(tell);
		return () => this.#listeners.delete(tell);
	}

	get files(): Files {
		const state =
			this.#place.parts === undefined
				? "unavailable"
				: this.#progress !== null
					? "fetching"
					: // A program that cleans up may empty the cache folder while the server runs.
						this.#removing === undefined &&
							this.#isWhole !== false &&
							this.#names.every((name) => existsSync(join(this.#home, name)))
						? "ready"
						: "absent";
		return { state, failure: this.#failure, left: existsSync(this.#home), progress: this.#progress };
	}

	get #names(): string[] {
		return [this.#program, MODEL, WORDS, SPEAKERS];
	}

	get mb(): number {
		const { parts } = this.#place;
		return parts === undefined ? 0 : Math.round((parts.program.bytes + parts.model.bytes + parts.words.bytes) / MB);
	}

	/** Ends once it is there or couldn't be got; `files` tells which. */
	fetch(): Promise<void> {
		const { parts } = this.#place;
		if (this.#fetching !== undefined) return this.#fetching.over;
		if (parts === undefined || this.#removing !== undefined || this.files.state !== "absent")
			return Promise.resolve();
		const stop = new AbortController();
		this.#failure = null;
		this.#at("program", 0, parts.program.bytes);
		const over = this.#fetched(parts, anyOf([stop.signal, this.#live, AbortSignal.timeout(FETCH_MS)]))
			.catch((error) => {
				if (!stop.signal.aborted) this.#failure = error instanceof Failure ? error.why : "disk";
			})
			.then(() => {
				this.#fetching = undefined;
				this.#progress = null;
				this.#tell();
			});
		this.#fetching = { stop, over };
		return over;
	}

	/** Compares its files once, as the program doesn't notice a damaged model and reads wrong sound. */
	async check(): Promise<boolean> {
		const { parts } = this.#place;
		if (parts === undefined || this.files.state !== "ready") return false;
		if (this.#isWhole === undefined) {
			this.#checking ??= this.#compared(parts, anyOf([this.#stop.signal, this.#live]))
				.then(
					(is) => {
						this.#isWhole = is;
						if (!is) this.#failure = "changed";
					},
					// Ended, or not to be read just now: the next one looks again.
					() => {},
				)
				.then(() => {
					this.#checking = undefined;
					this.#tell();
				});
			await this.#checking;
		}
		return this.#isWhole === true && this.files.state === "ready";
	}

	async #compared(parts: Parts, signal: AbortSignal): Promise<boolean> {
		const known: Readonly<Record<string, Content>> = {
			[this.#program]: parts.program.inside,
			[SPEAKERS]: parts.speakers,
			[WORDS]: parts.words,
			[MODEL]: parts.model,
		};
		for (const [name, { bytes, sha256 }] of Object.entries(known)) {
			const file = join(this.#home, name);
			if ((await stat(file)).size !== bytes) return false;
			const hash = createHash("sha256");
			await pipeline(createReadStream(file), hash, { signal });
			if (hash.digest("hex") !== sha256) return false;
		}
		return true;
	}

	/** Also ends what is fetched or runs. `files` tells whether something is left. */
	remove(): Promise<void> {
		this.#removing ??= this.#removed().then(() => {
			this.#removing = undefined;
			this.#tell();
		});
		return this.#removing;
	}

	async #removed(): Promise<void> {
		this.#fetching?.stop.abort();
		this.#stop.abort();
		// Windows deletes no program that runs.
		await Promise.allSettled([this.#fetching?.over, this.#checking, ...this.#running]);
		this.#failure = await rm(this.#home, { recursive: true, force: true, maxRetries: 3 }).then(
			() => null,
			() => "left" as const,
		);
		// What is left isn't used, even if it is all of it.
		this.#isWhole = this.#failure === null ? undefined : false;
		this.#speakers = undefined;
		this.#stop = new AbortController();
	}

	speakers(): Promise<Speaker[]> {
		this.#speakers ??= this.#listed().catch((error) => {
			this.#speakers = undefined;
			throw error;
		});
		return this.#speakers;
	}

	async #listed(): Promise<Speaker[]> {
		if (!(await this.check())) throw new Failure("changed");
		return this.#during((folder) => this.#speakersOf(this.#home, folder, this.#stop.signal));
	}

	/** A WAV; undefined when it is missing, not compared yet, slow, busy or fails, for the caller to ask macOS. */
	async say(
		speaker: string,
		text: string,
		signal?: AbortSignal,
		timeoutMs = SPEAK_MS,
	): Promise<Uint8Array | undefined> {
		if (this.files.state !== "ready" || this.#speaking >= AT_ONCE) return undefined;
		if (this.#isWhole === undefined) {
			void this.check();
			return undefined;
		}
		this.#speaking++;
		try {
			return await this.#during(async (folder) => {
				const [sound, words] = [join(folder, "answer.wav"), join(folder, "answer.txt")];
				// Node's pipe is a socket, which Linux can't open by a name, and Windows has no such name.
				const byPipe = this.#place.platform === "darwin";
				if (!byPipe) await writeFile(words, text, { mode: 0o600 });
				const voice = speaker === "" ? [] : ["-v", speaker];
				const args = ["speak", "--model", "q8", ...voice, "-f", byPipe ? "/dev/stdin" : words, "-o", sound];
				await run(join(this.#home, this.#program), args, {
					platform: this.#place.platform,
					folder,
					timeoutMs,
					text: byPipe ? text : undefined,
					signals: [signal, this.#live, this.#stop.signal],
				});
				return new Uint8Array(await readFile(sound));
			});
		} catch (error) {
			if (signal?.aborted) throw error;
			return undefined;
		} finally {
			this.#speaking--;
		}
	}

	/** A call that a removal ends and waits for. */
	async #during<A>(act: (folder: string) => Promise<A>): Promise<A> {
		const running = this.#temporary(act);
		this.#running.add(running);
		try {
			return await running;
		} finally {
			this.#running.delete(running);
		}
	}

	async #fetched(parts: Parts, signal: AbortSignal): Promise<void> {
		await this.#temporary(async (folder) => {
			const home = join(folder, "home");
			for (const name of [MODEL, SPEAKERS]) await mkdir(dirname(join(home, name)), { recursive: true });
			const archive = join(folder, basename(parts.program.url));
			await this.#get("program", parts.program, archive, signal);
			await this.#get("model", parts.model, join(home, MODEL), signal);
			await this.#get("words", parts.words, join(home, WORDS), signal);
			const unpacked = join(folder, "unpacked");
			await mkdir(unpacked);
			// Windows has it too, and its one also opens a zip.
			const tar =
				this.#place.platform === "win32"
					? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
					: "/usr/bin/tar";
			await run(tar, ["-xf", archive, "-C", unpacked], {
				platform: this.#place.platform,
				folder,
				timeoutMs: 60_000,
				signals: [signal],
			});
			const inner = join(unpacked, basename(archive).replace(/\.(tar\.gz|zip)$/, ""));
			const from = existsSync(inner) ? inner : unpacked;
			for (const name of [this.#program, SPEAKERS]) await rename(join(from, name), join(home, name));
			await this.#speakersOf(home, folder, signal).catch(failed("start"));
			// Else a power cut could leave the folder in place with files that aren't whole.
			for (const name of this.#names) {
				const file = await open(join(home, name), "r+");
				await file.sync().finally(() => file.close());
			}
			signal.throwIfAborted();
			await rm(this.#home, { recursive: true, force: true });
			await rename(home, this.#home);
			[this.#isWhole, this.#speakers] = [true, undefined];
		});
	}

	async #get(part: "program" | "model" | "words", { url, bytes, sha256 }: Part, to: string, signal: AbortSignal) {
		this.#at(part, 0, bytes);
		const response = await this.#place.fetch(url, { signal }).catch(failed("network"));
		if (!response.ok || response.body === null) throw new Failure("network");
		const reader = response.body.getReader();
		const hash = createHash("sha256");
		const file = await open(to, "wx", 0o600);
		let done = 0;
		try {
			for (;;) {
				const { value } = await reader.read().catch(failed("network"));
				if (value === undefined) break;
				done += value.length;
				if (done > bytes) throw new Failure("changed");
				hash.update(value);
				await file.appendFile(value);
				this.#at(part, done, bytes);
			}
		} finally {
			void reader.cancel().catch(() => {});
			await file.close();
		}
		if (done !== bytes || hash.digest("hex") !== sha256) throw new Failure("changed");
	}

	async #speakersOf(home: string, folder: string, signal: AbortSignal): Promise<Speaker[]> {
		const printed = await run(join(home, this.#program), ["voices", "--model", "q8", "--json"], {
			platform: this.#place.platform,
			folder,
			timeoutMs: START_MS,
			signals: [this.#live, signal],
		});
		return (JSON.parse(printed) as Printed).presets.map(({ id, name, gender, region, is_default }) => ({
			id,
			name,
			male: gender === "male",
			region: REGIONS[region] ?? "north",
			first: is_default,
		}));
	}

	#at(part: "program" | "model" | "words", done: number, bytes: number): void {
		const [mb, of] = [Math.floor(done / MB), Math.ceil(bytes / MB)];
		const was = this.#progress;
		if (was?.part === part && was.mb === mb) return;
		this.#progress = { part, mb, of };
		this.#tell();
	}

	#tell(): void {
		for (const tell of this.#listeners)
			try {
				tell();
			} catch {
				// Its page has just ended. Nobody would catch it here, and that ends the whole server.
			}
	}

	/** A folder of its own for one call, only this user's, gone when the call ends in any way. */
	async #temporary<A>(act: (folder: string) => Promise<A>): Promise<A> {
		await mkdir(this.#folder, { recursive: true, mode: 0o700 });
		const folder = await mkdtemp(join(this.#folder, TEMPORARY));
		try {
			return await act(folder);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	}
}
