import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { messages } from "./contract.ts";
import { messages as takeoverMessages } from "./takeover/messages.ts";
import { messages as lineMessages } from "./voice/line-messages.ts";
import { liveMessages } from "./voice/live-messages.ts";
import { messages as voiceMessages } from "./voice/messages.ts";

export default defineFacet((_host, self) => {
	for (const { translations } of [messages, takeoverMessages, voiceMessages, liveMessages, lineMessages])
		self.contribute(Translations, translations);
});
