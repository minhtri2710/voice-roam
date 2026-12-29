// Why Voice didn't take over from Bots.
import { voicePlugin } from "../plugin.ts";

const en = {
	adminOnly: "Only an Admin of this Pi can do this.",
	noBots: "The plugin Bots isn't installed here or is off, so there is nothing to take over.",
	oldBots: "Update Bots first: this version can't step aside.",
};

export const messages = voicePlugin.messages<typeof en, "takeover">({ en }, "takeover");
