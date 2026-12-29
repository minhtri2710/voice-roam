import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { FIRST_SETTINGS, Settings, SettingsKind, VoiceProjects } from "./contract.ts";
import { voicePlugin } from "./plugin.ts";
import { serveMeets } from "./takeover/meets-server.ts";
import { serveTakeover } from "./takeover/server.ts";
import { serveVoice } from "./voice/server.ts";

const SettingsValue = voicePlugin.thingValue(SettingsKind, "choices", {
	version: 1,
	schema: Settings,
	empty: FIRST_SETTINGS,
});

export default defineFacet((host) => {
	serveSelections(host, [VoiceProjects]);
	serveVoice(host);
	serveTakeover(host);
	serveMeets(host);
	thingServer(host, SettingsKind, {
		values: [SettingsValue],
		implement: ({ thing, self }) => {
			const stored = SettingsValue.at(self, thing);
			return {
				settings: () => stored.value,
				set: (next, ctx) => stored.update((now) => ({ ...now, ...next }), ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValue.start(thing, { ...FIRST_SETTINGS, ...input }, ctx);
		},
	});
});
