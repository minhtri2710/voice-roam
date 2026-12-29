// What the plugin Bots tells of its voice. Repeats Bots' voice/aside.ts and voice/contract.ts: Chord finds an object by its name
// and version, so Bots need not be installed.
import {
	arr,
	bool,
	bytes,
	EpochMs,
	method,
	nul,
	obj,
	oneOf,
	plugin,
	Server,
	SessionId,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";

export const BOTS = "beowulf.bots";
const botsPlugin = plugin(BOTS);
const Language = oneOf("vi", "en");
const RECORDING_BYTES = 960_044;

/** For Admins of this Pi. A Bots from before it could step aside doesn't have it. */
export const BotsVoiceSettings = botsPlugin.remote("voice-settings", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Each place where other settings begin than hold above it, from Pi down; where Bots' are disabled, voice is off. */
		places: method(
			obj({}),
			obj({
				places: arr(
					obj({
						workspace: WorkspaceId,
						name: str(),
						voice: obj({ listen: bool(), speak: bool(), language: Language }),
					}),
				),
			}),
		),
	},
});

const State = oneOf(
	"ready",
	"off",
	"not-macos",
	"old-macos",
	"no-tools",
	"no-model",
	"no-voice",
	"downloading",
	"unsupported",
	"failed",
);
/** Only `hearing` is asked: whether Hex is chosen. */
export const BotsVoice = botsPlugin.remote("voice", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { hex: bool() },
	methods: {
		check: method(
			obj({ session: SessionId }),
			obj({ language: Language, listen: State, speak: State, detail: str(), canDownload: bool(), hex: bool() }),
		),
		transcribe: method(
			obj({ session: SessionId, audio: bytes({ max: RECORDING_BYTES }) }),
			obj({ text: str(), hexFailed: bool() }),
		),
		speak: method(obj({ session: SessionId, after: EpochMs }), union([bytes(), nul()])),
		download: method(obj({ session: SessionId })),
		hearing: method(obj({}), obj({ hex: bool(), here: oneOf("ready", "missing", "broken"), mayChange: bool() })),
		setHearing: method(obj({ hex: bool() })),
	},
});
