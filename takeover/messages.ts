// Why Voice didn't take over from Bots.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

const en = {
	adminOnly: "Only an Admin of this Pi can do this.",
	noBots: "The plugin Bots isn't installed here or is off, so there is nothing to take over.",
	oldBots: "Update Bots first: this version can't step aside.",
};

const vi: CatalogShape<typeof en> = {
	adminOnly: "Chỉ Admin của Pi này làm được việc này.",
	noBots: "Plugin Bots chưa được cài ở đây hoặc đang tắt, nên không có gì để tiếp quản.",
	oldBots: "Hãy cập nhật Bots trước: phiên bản này chưa nhường phần giọng nói được.",
};

export const messages = voicePlugin.messages<typeof en, "takeover">({ en, vi }, "takeover");
