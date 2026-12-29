// VieNeu, a Vietnamese voice an Admin of this Pi may fetch, as the settings show it.
import {
	arr,
	bool,
	bytes,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

/**
 * Why it isn't there after a try. `network`: a file didn't come. `changed`: it isn't the file this version knows.
 * `start`: the program doesn't start on this machine. `disk`: it couldn't be unpacked or kept. `left`: it couldn't be
 * removed whole.
 */
export const FAILURES = ["network", "changed", "start", "disk", "left"] as const;
export const Files = obj({
	/** `unavailable`: there is no program for this system. */
	state: oneOf("unavailable", "absent", "fetching", "ready"),
	failure: union([oneOf(...FAILURES), nul()]),
	/** Some of it is on the machine, so it can be removed. */
	left: bool(),
	/** The file that comes now, in megabytes. */
	progress: union([obj({ part: oneOf("program", "model", "words"), mb: int(), of: int() }), nul()]),
});
export type Files = Static<typeof Files>;

export const REGIONS = ["north", "middle", "south"] as const;
export const Speaker = obj({
	id: str(),
	name: str(),
	male: bool(),
	region: oneOf(...REGIONS),
	/** The program's own first choice. */
	first: bool(),
});
export type Speaker = Static<typeof Speaker>;

/** For people only, and every change for Admins of this Pi: it holds for the whole Pi. */
export const VieneuVoice = voicePlugin.remote("vieneu", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/**
	 * `on`: it reads Vietnamese answers. `speaker`: "" for the program's own first choice. `talking`: the person talks live
	 * on a page of theirs.
	 */
	state: { files: union([Files, nul()]), on: bool(), speaker: str(), talking: bool() },
	methods: {
		/** `mb`: how much is fetched. */
		mine: method(obj({}), obj({ mayChange: bool(), mb: int() })),
		/** Starts it and answers; `files` says how it goes. */
		fetch: method(obj({})),
		/** Also stops what is being fetched. */
		remove: method(obj({})),
		choose: method(obj({ on: bool() })),
		speakers: method(obj({}), arr(Speaker)),
		setSpeaker: method(obj({ speaker: str({ max: 100 }) })),
		/** One fixed sentence. Refused, also while it is made, once the person talks live: their microphone would hear it. */
		sample: method(obj({ speaker: str({ max: 100 }) }), bytes()),
	},
});
