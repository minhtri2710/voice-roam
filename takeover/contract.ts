// Whether Voice has taken over from the plugin Bots, for the whole Pi.
import { bool, method, nul, obj, oneOf, Server, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

/** `none`: Bots isn't installed or is off. `old`: it can't step aside yet. */
export const BOTS_HERE = ["none", "old", "new"] as const;

/** For people only. Nothing here changes anything in Bots. */
export const Takeover = voicePlugin.remote("takeover", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** `alone`: no Bots runs on this Pi. */
	state: { taken: bool(), alone: bool() },
	methods: {
		look: method(obj({}), obj({ bots: oneOf(...BOTS_HERE), mayTake: bool() })),
		/**
		 * Copies Bots' voice settings of every place and its choice of Hex, then takes over: for Admins of this Pi. `failed`: the
		 * first place that couldn't be copied, and then Voice hasn't taken over. Copies nothing once it has.
		 */
		take: method(obj({}), obj({ failed: union([obj({ workspace: WorkspaceId, name: str() }), nul()]) })),
	},
});
