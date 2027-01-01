// The turns of the live mode: when what was said is over and goes, what is read aloud, and whether he can talk over it.
// It holds no clock of its own: the microphone's pieces are one, so that nothing is ever sent without sound coming in.
import { ready, whose } from "./live-text.ts";
import type { Language } from "./text.ts";

/** How long he is silent before his turn is over, and how long he can go on or end it before it is sent. */
export const PAUSE_MS = 700;
export const CANCEL_MS = 1_000;

export const PIECE_MS = 100;
/** Nobody spoke and nothing was read for this long: the mode ends. */
export const SILENCE_MS = 120_000;
/** How long what was read may still be heard: the room's echo, and macOS's delay in telling words. */
const TAIL_MS = 300;
const ECHO_MS = 1_000;
/** A message sent from here that the conversation doesn't show within this isn't waited for any more. */
export const SHOWS_MS = 5_000;
/** Two loud pieces in a row are somebody who speaks; one may be a click. */
const SPEAKS = 2;
/** Levels of a sound from 0 to 1. Speech is louder than this, and than three times the noise. */
const SPEECH = 0.008;
const NOISE = 3;
/** So many pieces tell how loud the room is. */
const ROOM = 30;
/** An echo below this isn't written down. In more noise than `NOISY` nothing is proven by its absence. */
const REMOVED = 0.004;
const NOISY = 0.01;
/** The browser takes about a second to learn the echo; then so many pieces have to show that it is gone. */
const LEARNS = 10;
const PROOF = 10;
/** From this likeness on, what the microphone hears follows what is played. */
const FOLLOWS = 0.6;

/** What was heard since the last close; `turn` counts the closes before it. */
export type Heard = { readonly turn: number; readonly text: string };
export type LiveNow = "starting" | "listening" | "sending" | "thinking" | "speaking";
export type LiveNote = "unsure" | "notSent";
export type LiveShown = {
	readonly live: LiveNow;
	readonly words: string;
	/** He may talk over what is read. */
	readonly over: boolean;
	/** An answer is read, or more of it is still to come. */
	readonly reads: boolean;
	readonly note: LiveNote | undefined;
	/** Not 0: a sentence wasn't read that should have been. Another number for each such answer, so each is told, once. */
	readonly unread: number;
};
export type Ports = {
	readonly hear: (sound: Int16Array) => void;
	/** The last text of what was heard since the last close. */
	readonly close: () => Promise<Heard>;
	/** Hex's text of what the last close ended. */
	readonly hex: () => Promise<string | null>;
	/** Null: not to be read to him. Without a sound of it, it fails. */
	readonly say: (text: string, entry: number) => Promise<Uint8Array | null>;
	/** Until it was played, or stopped by `quiet`. */
	readonly play: (sound: Uint8Array) => Promise<void>;
	/** How loud what is played is now. */
	readonly playing: () => number;
	readonly quiet: () => void;
	readonly send: (text: string) => Promise<void>;
	/** Into the message box, for him to send or not. */
	readonly box: (text: string) => void;
	readonly changed: () => void;
	readonly ended: (why: "silence" | undefined) => void;
};
/**
 * The answer as it is: `partial` while it is written, `done` once, with the entry's `id`. `closed`: something else follows
 * what is written, such as a tool call, so its last sentence is whole.
 */
export type Answer = {
	readonly id: number;
	readonly partial: string | undefined;
	readonly closed?: boolean;
	readonly done: string | undefined;
	readonly busy: boolean;
	/** The newest entry of the conversation. */
	readonly newest: number;
	/** The entries of the messages people sent, in order, with spaces between. */
	readonly asked?: string;
	/** The newest message that answered a decision card in this talk: what follows it is another answer. */
	readonly card?: number;
};

const join = (...texts: readonly string[]) => texts.filter((text) => text !== "").join(" ");
const levelOf = (sound: Float32Array) =>
	Math.sqrt(sound.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, sound.length));

export class LiveMode {
	readonly #ports: Ports;
	readonly #of: { readonly language: Language; readonly speaks: boolean; readonly hex: boolean };
	#over = false;

	/** This turn's words that are closed, and those still changing. */
	#kept = "";
	#words = "";
	#latest: Heard = { turn: 0, text: "" };
	/** The turn that is heard now: news of an earlier one come late. */
	#hearing = 0;
	#closing = false;
	/** Pieces left until it is sent; undefined while nothing is about to be sent. */
	#left: number | undefined;
	#turn = 0;
	#note: LiveNote | undefined;
	#unread = 0;
	/**
	 * Counts the answers: all that is written to one message, or in one run without a new one, also around tool calls.
	 * `#begun`: something of this one was written; `#ends`: a message came meanwhile, so it ends with this entry.
	 */
	#nth = 1;
	#begun = false;
	#ends = false;
	/** No more is read of the answers up to this one. */
	#silent = 0;

	#levels: number[] = [];
	#loudRun = 0;
	#quietRun = 0;
	#idle = 0;

	#busy = false;
	/** The first news of the conversation is what was there before. */
	#knows = false;
	#awaits = false;
	#asked = 0;
	#card = 0;
	/** Messages of this mode that the conversation doesn't show yet, each with the pieces it is still waited for. */
	#own: { left: number }[] = [];
	#id = 0;
	#read = 0;
	#last = "";
	/** The newest entry when the answer that is being written began. */
	#since: number | undefined;
	/** With each sentence the entry it is looked up by: its own answer's, or `#since`. */
	#queue: {
		readonly text: string;
		readonly entry: number;
		readonly nth: number;
		sound?: Promise<Uint8Array | null>;
	}[] = [];
	/** Something is read or made for it; `#playing`: it sounds. */
	#reading = false;
	#playing = false;
	/** The answer whose sentence is read or made, and the one he hears; 0: none, also while more of the last is unwritten. */
	#now = 0;
	#heard = 0;
	#reads = 0;
	#sinceRead = Number.POSITIVE_INFINITY;
	/** What was read since what is heard now began. */
	#aloud = "";
	#proof: { floor: number; heard: number; loud: number } | undefined;
	#pairs: [heard: number, played: number][] = [];
	#clear = false;
	/** It heard itself: it isn't tried again in this mode. */
	#echoes = false;

	constructor(ports: Ports, of: { language: Language; speaks: boolean; hex: boolean }) {
		this.#ports = ports;
		this.#of = of;
	}

	get shown(): LiveShown {
		const words = join(this.#kept, this.#words);
		const live =
			this.#left !== undefined
				? "sending"
				: words !== "" && !this.#playing
					? "listening"
					: this.#playing
						? "speaking"
						: this.awaits || this.#reading
							? "thinking"
							: "listening";
		return { live, words, over: this.#clear, reads: this.#heard > 0, note: this.#note, unread: this.#unread };
	}

	/** An answer is still to come. */
	get awaits(): boolean {
		return this.#busy || this.#awaits;
	}

	/** A tenth of a second of the microphone. */
	piece(sound: Float32Array): void {
		if (this.#over) return;
		this.#own = this.#own.filter((one) => --one.left > 0);
		const level = levelOf(sound);
		// Before it has heard the room for a while, a loud beginning is taken for him, not for noise.
		const floor = this.#levels.length < ROOM ? 0 : Math.min(level, ...this.#levels);
		this.#levels = [...this.#levels.slice(1 - ROOM), level];
		const deaf = !this.#clear && (this.#playing || this.#sinceRead < TAIL_MS / PIECE_MS);
		this.#ports.hear(
			deaf ? new Int16Array(sound.length) : Int16Array.from(sound, (one) => Math.max(-1, Math.min(1, one)) * 0x7fff),
		);
		if (this.#playing) this.#measure(level);
		const loud = !deaf && level > Math.max(SPEECH, floor * NOISE);
		this.#loudRun = loud ? this.#loudRun + 1 : 0;
		this.#quietRun = loud ? 0 : this.#quietRun + 1;
		if (!this.#playing) {
			this.#sinceRead++;
			const wait = this.#clear ? ECHO_MS : TAIL_MS;
			if (this.#sinceRead >= wait / PIECE_MS && this.#words === "" && !this.#closing) this.#forget();
		}
		this.#goOn();
		const said = join(this.#kept, this.#words) !== "";
		if (this.#left !== undefined) {
			if (--this.#left <= 0 && this.#loudRun === 0 && !this.#closing) this.#send();
		} else if (said && !this.#closing && this.#quietRun >= PAUSE_MS / PIECE_MS) this.#pause();
		this.#idle = said || loud || this.#reading || this.#busy || this.#awaits ? 0 : this.#idle + 1;
		if (this.#idle >= SILENCE_MS / PIECE_MS) {
			this.end("silence");
			return;
		}
		this.#speak();
		this.#ports.changed();
	}

	/** What was heard since the last close, as it is now. */
	heard(heard: Heard): void {
		if (this.#over || heard.turn < this.#hearing) return;
		this.#latest = heard;
		if (this.#closing) return;
		const words = heard.text;
		this.#words = words;
		if (words !== "") this.#note = undefined;
		this.#goOn();
		const isMade = this.#reading || this.#queue[0]?.sound !== undefined;
		if (words !== "" && this.#whose(words) === "mine") {
			this.#unread = 0;
			// He goes on to something else: nothing that was answered before is read.
			if (isMade) this.#silence(this.#begun ? this.#nth : this.#nth - 1);
		}
		this.#ports.changed();
	}

	answer({ id, partial, closed = false, done, busy, newest, asked = "", card = 0 }: Answer): void {
		if (this.#over) return;
		this.#busy = busy;
		const messages = asked.split(" ").map(Number);
		if (!this.#knows)
			[this.#knows, this.#id, this.#last, this.#asked] = [true, id, done ?? "", Math.max(...messages)];
		const wasWriting = this.#since !== undefined;
		const joined = () => {
			if (wasWriting) this.#ends = true;
			else this.#next();
		};
		if (card > this.#card) {
			this.#card = card;
			joined();
		}
		let typed = 0;
		for (const message of messages) {
			if (message <= this.#asked) continue;
			this.#asked = message;
			joined();
			// His own words ended the reading before they were sent.
			if (this.#own.shift() === undefined) typed = message;
		}
		if (typed > 0) this.#hush();
		// The answer that was just finished may be told once more as one being written.
		const isWritten = partial !== undefined && partial !== "" && !this.#last.startsWith(partial);
		if (!isWritten || typed > 0) this.#since = undefined;
		if (done !== undefined && id !== this.#id) {
			// What was answered before a typed message isn't read after it.
			if (id > typed) this.#add(ready(done, this.#of.language, true), id);
			if (this.#ends) this.#next();
			[this.#id, this.#read, this.#last, this.#since] = [id, 0, done, undefined];
			this.#awaits = false;
		} else if (isWritten) {
			this.#last = "";
			this.#since ??= newest;
			this.#add(ready(partial, this.#of.language, closed), this.#since);
			this.#awaits = false;
		} else this.#read = 0; // What was written is an entry now, or was broken off and left none: the next try begins anew.
		if (!busy) this.#next();
		this.#speak();
		this.#readOut();
		this.#ports.changed();
	}

	/** Stops the answer he hears, also what is still written of it, and listens; the next one is read. */
	interrupt(): void {
		if (this.#over || this.#heard === 0) return;
		this.#silence(this.#heard);
		this.#ports.changed();
	}

	/** Headphones came or went: whether its own voice comes back has to be shown anew. */
	otherRoom(): void {
		[this.#clear, this.#echoes, this.#proof] = [false, false, undefined];
	}

	/** The reader ends it: what wasn't sent is dropped. */
	drop(): void {
		if (this.#over) return;
		this.#over = true;
		this.#hush();
	}

	/** What wasn't sent goes into the message box. */
	end(why?: "silence"): void {
		if (this.#over) return;
		const text = join(this.#kept, this.#words);
		if (text !== "" && (this.#words === "" || this.#whose(this.#words) !== "echo")) this.#ports.box(text);
		else if (this.#kept !== "") this.#ports.box(this.#kept);
		this.#hush();
		this.#over = true;
		this.#ports.ended(why);
	}

	/** Speech in the second before the sending takes it back. */
	#goOn(): void {
		if (this.#left === undefined) return;
		if (this.#loudRun >= SPEAKS || (!this.#closing && this.#words !== "")) {
			this.#left = undefined;
			this.#turn++;
		}
	}

	#pause(): void {
		const turn = ++this.#turn;
		const before = this.#kept;
		this.#left = CANCEL_MS / PIECE_MS;
		this.#closing = true;
		void this.#ports.close().then(
			(heard) => {
				this.#hearing = heard.turn + 1;
				this.#closed(turn, before, heard.text);
			},
			// The mode's server says why it ended; the words shown last are kept.
			() => this.#closed(turn, before, this.#words, true),
		);
	}

	#closed(turn: number, before: string, text: string, failed = false): void {
		if (this.#over) return;
		this.#closing = false;
		this.#words = failed || this.#latest.turn < this.#hearing ? "" : this.#latest.text;
		const mine = text === "" ? "mine" : this.#whose(text);
		if (mine === "echo") this.#hearsItself();
		else this.#kept = join(before, text);
		if (mine === "unsure") {
			this.#hearsItself();
			this.#leave("unsure");
		} else if (failed) this.#leave("notSent");
		else if (this.#kept === "") this.#left = undefined;
		else if (this.#of.hex && mine === "mine" && text !== "" && this.#left !== undefined && turn === this.#turn)
			void this.#ports.hex().then(
				(better) => {
					if (this.#over || turn !== this.#turn || this.#left === undefined || !better) return;
					if (this.#whose(better) !== "mine") return;
					this.#kept = join(before, better);
					this.#ports.changed();
				},
				() => {},
			);
		this.#ports.changed();
	}

	/** This turn's text goes into the box instead. */
	#leave(note?: LiveNote): void {
		const text = this.#kept;
		[this.#kept, this.#left, this.#note] = ["", undefined, note];
		this.#turn++;
		if (text !== "") this.#ports.box(text);
	}

	#send(): void {
		const text = this.#kept;
		[this.#kept, this.#left, this.#awaits, this.#note] = ["", undefined, true, undefined];
		this.#unread = 0;
		this.#turn++;
		const own = { left: SHOWS_MS / PIECE_MS };
		this.#own.push(own);
		void this.#ports.send(text).catch(() => {
			this.#own = this.#own.filter((one) => one !== own);
			this.#awaits = false;
			this.#note = "notSent";
			this.#ports.box(text);
			this.#ports.changed();
		});
	}

	#add(sentences: readonly string[], entry: number): void {
		this.#begun = true;
		if (this.#of.speaks && this.#nth > this.#silent)
			for (const text of sentences.slice(this.#read)) this.#queue.push({ text, entry, nth: this.#nth });
		this.#read = Math.max(this.#read, sentences.length);
	}

	/** What is written from now on is another answer. */
	#next(): void {
		if (this.#begun) this.#nth++;
		[this.#begun, this.#ends] = [false, false];
	}

	#isHis(): boolean {
		return this.#left !== undefined || this.#closing || this.#loudRun > 0 || join(this.#kept, this.#words) !== "";
	}

	/** Reads what is next, unless he is speaking. */
	#speak(): void {
		if (this.#reading || this.#queue.length === 0 || this.#isHis()) return;
		this.#reading = true;
		this.#proof = this.#clear || this.#echoes ? undefined : { floor: Math.min(...this.#levels), heard: 0, loud: 0 };
		this.#pairs = [];
		void this.#readOn(++this.#reads);
	}

	async #readOn(mine: number): Promise<void> {
		for (let next = this.#queue.shift(); next !== undefined; next = this.#queue.shift()) {
			this.#now = next.nth;
			this.#readOut();
			// The one after it is made while this one plays.
			const made = next.sound ?? this.#ports.say(next.text, next.entry);
			const sound = await made.catch(() => undefined);
			if (mine !== this.#reads) return;
			if (sound === undefined) this.#fails(next.nth);
			if (!sound) continue;
			// He began to speak while it was made: it waits, and his words drop it.
			if (this.#sinceRead >= TAIL_MS / PIECE_MS && this.#isHis()) {
				this.#queue.unshift({ ...next, sound: Promise.resolve(sound) });
				this.#stopped();
				return;
			}
			this.#aloud = join(this.#aloud, next.text);
			[this.#playing, this.#heard] = [true, next.nth];
			const played = this.#ports.play(sound).catch(() => {
				if (mine === this.#reads) this.#fails(next.nth);
			});
			const after = this.#queue[0];
			if (after !== undefined) {
				after.sound = this.#ports.say(after.text, after.entry);
				after.sound.catch(() => {});
			}
			await played;
			if (mine !== this.#reads) return;
			[this.#playing, this.#sinceRead] = [false, 0];
		}
		const proof = this.#proof;
		if (proof !== undefined && proof.floor < NOISY && proof.heard - LEARNS >= PROOF)
			this.#clear = proof.loud <= (proof.heard - LEARNS) / 10;
		this.#stopped();
		this.#ports.changed();
	}

	#fails(nth: number): void {
		this.#unread = nth;
		this.#ports.changed();
	}

	/** Reads no more of the answers up to `nth`. */
	#silence(nth: number): void {
		this.#silent = nth;
		// Stopping the sound also stops what is made ahead of the next answer: that is made again.
		const rest = this.#queue.filter((one) => one.nth > nth).map(({ sound, ...one }) => one);
		if (this.#reading && this.#now > nth) return;
		this.#hush();
		this.#queue = rest;
	}

	#hush(): void {
		[this.#queue, this.#heard] = [[], 0];
		if (!this.#reading) return;
		this.#reads++;
		this.#stopped();
		this.#ports.quiet();
	}

	#stopped(): void {
		if (this.#playing) this.#sinceRead = 0;
		[this.#reading, this.#playing, this.#proof] = [false, false, undefined];
		this.#readOut();
	}

	/** Forgets the answer he hears once nothing is left to read of it, and nothing more of it is being written. */
	#readOut(): void {
		const isRead = (this.#reading && this.#now === this.#heard) || this.#queue.some(({ nth }) => nth === this.#heard);
		const isWritten = this.#since !== undefined && this.#nth === this.#heard;
		if (!isRead && !isWritten) this.#heard = 0;
	}

	#measure(level: number): void {
		const played = this.#ports.playing();
		if (played > 0) this.#pairs = [...this.#pairs.slice(-29), [level, played]];
		const proof = this.#proof;
		if (proof === undefined || played === 0) return;
		if (++proof.heard > LEARNS && level > Math.max(REMOVED, proof.floor * NOISE)) proof.loud++;
	}

	#forget(): void {
		[this.#aloud, this.#pairs] = ["", []];
	}

	#hearsItself(): void {
		[this.#clear, this.#echoes] = [false, true];
	}

	#whose(words: string): "mine" | "echo" | "unsure" {
		if (this.#aloud === "") return "mine";
		const said = whose(words, this.#aloud);
		const comesBack = follows(this.#pairs);
		if (said === "mine") return comesBack ? "unsure" : said;
		// Where nothing came back of what was read, he may have used its words.
		return said === "echo" && this.#clear && !comesBack ? "unsure" : said;
	}
}

/** Whether the microphone gets louder and quieter with what is played, up to half a second later. */
function follows(pairs: readonly (readonly [number, number])[]): boolean {
	const log = (level: number) => Math.log(level + 0.001);
	for (let late = 0; late <= 5; late++) {
		const both = pairs.slice(late).map(([heard], at) => [log(heard), log(pairs[at]![1])] as const);
		if (both.length < 8) return false;
		const mean = (of: 0 | 1) => both.reduce((sum, one) => sum + one[of], 0) / both.length;
		const [a, b] = [mean(0), mean(1)];
		let [top, left, right] = [0, 0, 0];
		for (const [heard, played] of both) {
			top += (heard - a) * (played - b);
			left += (heard - a) ** 2;
			right += (played - b) ** 2;
		}
		if (left > 0 && right > 0 && top / Math.sqrt(left * right) >= FOLLOWS) return true;
	}
	return false;
}
