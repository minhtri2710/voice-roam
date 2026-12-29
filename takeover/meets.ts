// How a page meets Bots. Bots' table on the page says who does speech there, and Voice may add to it only where the page has it:
// Pi reports a word for a table nobody serves.
import { bool, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

const params = { page: str({ min: 1, max: 40 }) };

/** Held by a page for as long as it has Bots' table. */
export const HasTable = voicePlugin.remote(
	"has-table",
	{ version: 1, params, hostAddress: () => Server(), admission: obj({}), state: {}, methods: {} },
	{ linger: false },
);
/** Whether Voice has taken over, for a page that has Bots' table: refused to any other. */
export const Meets = voicePlugin.remote("meets", {
	version: 1,
	params,
	hostAddress: () => Server(),
	admission: obj({}),
	state: { taken: bool() },
	methods: {},
});
