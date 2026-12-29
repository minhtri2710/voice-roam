// What the settings of Voice say.
import { voicePlugin } from "../plugin.ts";

const en = {
	settings: "Voice",
	listen: "Microphone",
	listenLine:
		"In the message box of every session here, for who may send there. The sound stays on the machine Pi runs on.",
	speak: "Read answers aloud",
	speakLine: "Finished answers, with the voices of the machine Pi runs on.",
	answers: "Which answers",
	spoken: "Only to what you spoke",
	every: "Every answer",
	language: "Language",
	vi: "Vietnamese",
	en: "English",
	makeSettings: "Voice here and below follows these settings instead of the ones above.",
	oldBots: "Update Bots first. Until then Voice does nothing, and Bots keeps its own microphone.",
	takeOver: "Take over from Bots",
	takeOverLine:
		"Until then Voice does nothing, and Bots keeps its own microphone. Taking over copies the voice settings of Bots for every place and replaces the ones here.",
	takeOverAdmin: "Only an Admin of this Pi can take over from Bots. Until then Voice does nothing.",
	takeOverFailed: (place: string) => `Voice didn't take over: the settings of ${place} couldn't be copied.`,
};

export const messages = voicePlugin.messages<typeof en, "view">({ en }, "view");
