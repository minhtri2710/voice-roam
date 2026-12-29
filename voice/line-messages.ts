// The microphone's short lines.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

const en = {
	details: "About the microphone",
	first: "Your recording goes to the Mac Pi runs on, which turns it into text and deletes it. The text you send goes to the session's model provider.",
	start: "Start talking",
	written: "Written, not sent",
	nothingHeard: "No words heard",
	noMicrophone: "Microphone not allowed",
	notWritten: "Couldn't be written down",
	failed: "That didn't work",
	hexFailed: "Written by macOS, not Hex",
	notSpoken: "Answer not spoken",
	spokenLanguage: "Spoken language",
	vi: "Vietnamese",
	en: "English",
	languageFor: (place: string) => `For everyone in ${place}. A change ends talking live.`,
};
const vi: CatalogShape<typeof en> = {
	details: "Về micro",
	first: "Bản ghi âm được gửi đến máy Mac chạy Pi, chuyển thành chữ ở đó rồi xoá. Phần chữ bạn gửi sẽ đến nhà cung cấp mô hình của phiên.",
	start: "Bắt đầu nói",
	written: "Đã ghi, chưa gửi",
	nothingHeard: "Không nghe thấy lời nào",
	noMicrophone: "Micro chưa được phép",
	notWritten: "Không ghi lại được",
	failed: "Không thực hiện được",
	hexFailed: "macOS đã ghi, không phải Hex",
	notSpoken: "Không đọc được câu trả lời",
	spokenLanguage: "Ngôn ngữ nói",
	vi: "Tiếng Việt",
	en: "Tiếng Anh",
	languageFor: (place) => `Cho mọi người ở ${place}. Khi đổi, cuộc nói chuyện trực tiếp sẽ kết thúc.`,
};

export const messages = voicePlugin.messages<typeof en, "line">({ en, vi }, "line");
