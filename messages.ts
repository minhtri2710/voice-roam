// What the kind of the settings says.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "./plugin.ts";

const en = {
	tickRead: "See the voice settings",
	tickEdit: "Change the voice settings",
};

const vi: CatalogShape<typeof en> = {
	tickRead: "Xem cài đặt giọng nói",
	tickEdit: "Đổi cài đặt giọng nói",
};

export const messages = voicePlugin.messages<typeof en>({ en, vi });
