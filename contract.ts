// The voice settings of a place: the nearest ones hold. Everything is off at first.
import { admin, bool, method, obj, oneOf, opt, type Static, viewer } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const LANGUAGES = ["vi", "en"] as const;
/** Which answers are read aloud: those to what the reader spoke, or every one. */
export const ANSWERS = ["spoken", "every"] as const;
const FIELDS = { listen: bool(), speak: bool(), language: oneOf(...LANGUAGES), answers: oneOf(...ANSWERS) };
export const Settings = obj(FIELDS);
export type Settings = Static<typeof Settings>;
/** The fields to change; every other one stays as it is. */
export const SettingsEdit = obj({
	listen: opt(FIELDS.listen),
	speak: opt(FIELDS.speak),
	language: opt(FIELDS.language),
	answers: opt(FIELDS.answers),
});
export const FIRST_SETTINGS: Settings = { listen: false, speak: false, language: "en", answers: "spoken" };

export const SettingsKind = voicePlugin.thing("settings", {
	version: 1,
	override: true,
	make: { atLeast: admin, for: "people" },
	seed: { name: "Voice", input: {} },
	state: { settings: Settings },
	methods: { set: method(SettingsEdit) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "set"], atLeast: admin },
	},
	input: SettingsEdit,
});

/** Every project below a place: their names help macOS hear them. */
export const VoiceProjects = voicePlugin.selection("projects", {
	kinds: [Project],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});
