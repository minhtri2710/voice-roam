import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, command, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages, SettingsKind } from "./contract.ts";
import { voicePlugin } from "./plugin.ts";
import { messages as takeoverMessages } from "./takeover/messages.ts";
import { HoldsTable, tellBots } from "./takeover/page.ts";
import { messages as vieneuMessages } from "./vieneu/messages.ts";
import { messages as viewMessages } from "./view/messages.ts";
import { MakeSettings, SETTINGS_READ, Settings } from "./view/settings.tsx";
import { messages as lineMessages } from "./voice/line-messages.ts";
import { TalkLiveKey } from "./voice/live-key.ts";
import { liveMessages } from "./voice/live-messages.ts";
import { messages as voiceMessages } from "./voice/messages.ts";
import { Microphone } from "./voice/microphone.tsx";

export default defineFacet((host, self) => {
	// A plugin adds its translations in one call.
	const parts = [messages, viewMessages, takeoverMessages, voiceMessages, liveMessages, lineMessages, vieneuMessages];
	self.contribute(
		Translations,
		parts.flatMap(({ translations }) => translations),
	);
	tellBots(host);
	pageHold(self, HoldsTable);
	command(self, TalkLiveKey);
	composerPart(self, { slot: "controls", part: voicePlugin.id("microphone"), component: Microphone });
	thingPage(self, SettingsKind, {
		title: viewMessages.message("settings"),
		icon: ChatBubbleIcon,
		views: [],
		configuration: true,
		make: { component: MakeSettings },
		settings: { component: Settings, read: SETTINGS_READ },
	});
});
