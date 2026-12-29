// The settings that hold for a place, on the page.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { type Settings, SettingsKind } from "../contract.ts";

const READ = ["settings"] as const;

export function useSettings(workspace: WorkspaceId): Settings | undefined {
	const things = useThings(workspace, { kind: SettingsKind });
	const nearest = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	const hold = useThing(SettingsKind, workspace, nearest as Parameters<typeof useThing<typeof SettingsKind>>[2], READ);
	return hold.kind === "ready" ? hold.held.data.settings : undefined;
}
