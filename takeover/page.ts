// Whether Voice does speech on this page, and how the page tells Bots so. Never both: Voice draws and reads only once Bots'
// table on this page says "yes", or where neither the server nor the page has a Bots.
import { contribute, type FacetHost, type PiRoamPrincipal, plugin, uuidv7 } from "@earendil-works/pi-roam/v1";
import { useHeld, useHost, useRegistry, useWatch } from "@earendil-works/pi-roam/v1/web";
import { ComposerParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { voicePlugin } from "../plugin.ts";
import { BOTS } from "./bots.ts";
import { Takeover } from "./contract.ts";
import { HasTable, Meets } from "./meets.ts";

/** Repeats Bots' voice/aside.ts: while it isn't "no", Bots draws no microphone and reads nothing aloud. */
type Elsewhere = "asking" | "yes" | "no";
const VoiceElsewhere = plugin(BOTS).registry<Elsewhere, Elsewhere>("voice-elsewhere", { version: 1 });
/** Bots' microphone in the message box, by every Bots so far. */
const BOTS_PART = plugin(BOTS).id("voice");
const PAGE = { page: uuidv7() };
const ALONE = ["alone"] as const;
const NOTHING = [] as const;

/** Bots' table where this page has it. Not waited for: Pi reports a wait for what isn't there, and draws anew after an update. */
const useTable = () => useHost().usableRegistry(VoiceElsewhere);

/** Tells the server, for as long as the page lives, whether it has Bots' table. */
export function HoldsTable() {
	useHeld(HasTable, useTable() === undefined ? undefined : PAGE, NOTHING);
	return null;
}

/** Tells Bots' table. The server refuses `Meets` to a page without one, and then nothing is told. */
export function tellBots(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, voicePlugin.id("tells"), (self) => {
		const { taken } = self.get(Meets, PAGE);
		self.contribute(
			VoiceElsewhere,
			self.derive([taken], ([is]) => (is ? "yes" : "no")),
		);
	});
}

export function useIsOurs(): boolean {
	const table = useTable();
	const told = useWatch(table);
	const parts = useRegistry(ComposerParts);
	const hold = useHeld(Takeover, {}, ALONE);
	// The server hears of a change of plugins later than the page, so the page's own parts count too.
	const isAlone = hold.kind === "ready" && hold.held.data.alone && parts !== undefined && !parts.has(BOTS_PART);
	return table === undefined ? isAlone : told === "yes";
}
