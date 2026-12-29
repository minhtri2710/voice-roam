// What the settings of Voice say.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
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
	tookOver: "Taken over from Bots",
	tookOverLine: "Voice has the microphone now, with the voice settings of Bots.",
	takeOverAdmin: "Only an Admin of this Pi can take over from Bots. Until then Voice does nothing.",
	takeOverFailed: (place: string) => `Voice didn't take over: the settings of ${place} couldn't be copied.`,
};

const vi: CatalogShape<typeof en> = {
	settings: "Voice",
	listen: "Micro",
	listenLine: "Trong ô tin nhắn của mọi phiên ở đây, cho người được gửi tin ở đó. Âm thanh chỉ ở trên máy chạy Pi.",
	speak: "Đọc câu trả lời thành tiếng",
	speakLine: "Đọc những câu trả lời đã xong, bằng giọng của máy chạy Pi.",
	answers: "Đọc câu trả lời nào",
	spoken: "Chỉ khi bạn đã nói",
	every: "Mọi câu trả lời",
	language: "Ngôn ngữ",
	vi: "Tiếng Việt",
	en: "Tiếng Anh",
	makeSettings: "Voice ở đây và ở các cấp dưới sẽ theo cài đặt này, không theo cài đặt ở cấp trên.",
	oldBots: "Hãy cập nhật Bots trước. Cho đến lúc đó Voice không làm gì, và Bots vẫn dùng micro của nó.",
	takeOver: "Tiếp quản từ Bots",
	takeOverLine:
		"Cho đến lúc đó Voice không làm gì, và Bots vẫn dùng micro của nó. Khi tiếp quản, cài đặt giọng nói của Bots ở mọi nơi được sao chép sang và thay cho cài đặt ở đây.",
	tookOver: "Đã tiếp quản từ Bots",
	tookOverLine: "Giờ Voice dùng micro, với cài đặt giọng nói của Bots.",
	takeOverAdmin: "Chỉ Admin của Pi này có thể tiếp quản từ Bots. Cho đến lúc đó Voice không làm gì.",
	takeOverFailed: (place) => `Voice chưa tiếp quản: không sao chép được cài đặt của ${place}.`,
};

export const messages = voicePlugin.messages<typeof en, "view">({ en, vi }, "view");
