// The key of Talk live. Pi leaves alone what is pressed while an input method composes, runs it once for a held key, and lets
// each person change it.
import type { Command } from "@earendil-works/pi-roam/v1/web";
import { voicePlugin } from "../plugin.ts";
import { liveMessages } from "./live-messages.ts";

export const TalkLiveKey: Command = {
	id: voicePlugin.id("talk-live"),
	title: liveMessages.message("command"),
	keys: [{ key: "mod+shift+e", platform: "mac" }],
};
