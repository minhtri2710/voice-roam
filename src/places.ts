// The settings that hold for a place, read as the server.
import {
	type Ctx,
	idOf,
	type PiRoamPrincipal,
	ThingsList,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FIRST_SETTINGS, type Settings, SettingsKind } from "../contract.ts";

export type Call = Ctx<PiRoamPrincipal>;

export async function settingsRows(workspace: WorkspaceId, ctx: Call) {
	const { list } = await ctx.get(ThingsList, { workspace, kind: SettingsKind.name, from: "" });
	const rows = await list.watch(ctx);
	const all = rows.value.rows;
	await rows.stop();
	return all;
}

/** Without speech: where it is not Voice's to do, whatever is chosen. */
export const silent = (settings: Settings): Settings => ({ ...settings, listen: false, speak: false });

/** Where they are disabled, voice is off. */
export async function settingsAt(workspace: WorkspaceId, ctx: Call): Promise<Settings> {
	const row = (await settingsRows(workspace, ctx)).findLast(({ hidden }) => !hidden);
	const thing = row && idOf(SettingsKind, row);
	if (thing === undefined) return FIRST_SETTINGS;
	const held = withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "read");
	return held?.settings.value ?? FIRST_SETTINGS;
}
