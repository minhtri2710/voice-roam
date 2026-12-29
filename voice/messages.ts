// What the voice part says on the page.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

/** Why macOS can't turn speech into text, also where Hex was to do it. */
const macos = {
	"old-macos": "macOS can't turn speech into text here: it needs macOS 26 or later on the machine Pi runs on.",
	"no-tools":
		"macOS can't turn speech into text here yet: the Mac Pi runs on needs Apple's Command Line Tools, once (run xcode-select --install there).",
	"no-model": "macOS has no speech model for this language yet.",
	unsupported: "macOS on the machine Pi runs on can't transcribe this language.",
};

const en = {
	...macos,
	voice: "Voice",
	talk: "Talk",
	stopTalking: "Stop and write it down",
	starting: "Waiting for the microphone…",
	recording: (seconds: number) => `Recording, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
	discard: "Discard",
	writing: "Writing it down…",
	written: "Written into the message box. Nothing is sent until you press Send.",
	nothingHeard: "No words were heard.",
	noMicrophone: "The browser didn't let this page use a microphone. Allow it in the browser's settings for this page.",
	speaking: "Speaking the answer",
	stopSpeaking: "Stop",
	play: "Play the answer",
	hexFailed: "Hex couldn't do it this time, so macOS turned it into text.",
	hearing: "Speech to text by",
	hearingLine:
		"For this whole Pi. Hex is a program on the Mac Pi runs on: the recording stays on that Mac with either. When Hex is missing, slow or fails, macOS does it and the page says so.",
	macos: "macOS",
	hex: "Hex",
	hexMissing: "Hex isn't in the Applications folder of the Mac Pi runs on, so macOS does it.",
	hexBroken: "Hex is on the Mac Pi runs on but doesn't start, so macOS does it.",
	/** `why`: the state macOS is in. */
	neither: (why: string) =>
		`Hex couldn't do it this time, and neither could macOS. ${macos[why as keyof typeof macos] ?? ""}`.trim(),
	adminOnly: "Only an Admin of this Pi can change this.",
	insecure:
		"There is no microphone at this address: browsers allow it only over https, or on the machine Pi runs on itself.",
	"not-macos": "There is no voice here: it needs macOS on the machine Pi runs on.",
	onlyReads: "There is no microphone here: it needs macOS on the machine Pi runs on.",
	"no-voice": "Answers aren't spoken: this voice isn't installed on the Mac Pi runs on.",
	downloading: "macOS is getting the speech model. This can take some minutes.",
	failed: "Voice doesn't work on the machine Pi runs on.",
	download: "Download",
	downloadLine: "macOS gets the model from Apple and keeps it for the whole Mac.",
	askAdmin: "An Admin of this Pi can download it here.",
	voiceOff: "Voice is off in the settings.",
	mayNotSend: "Talking needs the right to send in this session.",
	busy: "Too much is being transcribed or spoken right now. Try again in a moment.",
	badRecording: "This isn't a recording from this page, or it is too long.",
	notWritten: "The recording couldn't be turned into text.",
	notSpoken: "The answer couldn't be spoken.",
};

const macosVi: typeof macos = {
	"old-macos": "macOS ở đây không chuyển được lời nói thành chữ: máy chạy Pi cần macOS 26 trở lên.",
	"no-tools":
		"macOS ở đây chưa chuyển được lời nói thành chữ: máy Mac chạy Pi cần Command Line Tools của Apple, cài một lần (chạy xcode-select --install trên máy đó).",
	"no-model": "macOS chưa có mô hình giọng nói cho ngôn ngữ này.",
	unsupported: "macOS trên máy chạy Pi không chuyển được ngôn ngữ này thành chữ.",
};

const vi: CatalogShape<typeof en> = {
	...macosVi,
	voice: "Giọng nói",
	talk: "Nói",
	stopTalking: "Dừng và ghi thành chữ",
	starting: "Đang chờ micro…",
	recording: (seconds) => `Đang ghi âm, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
	discard: "Bỏ",
	writing: "Đang ghi thành chữ…",
	written: "Đã ghi vào ô tin nhắn. Chưa có gì được gửi cho đến khi bạn bấm Gửi.",
	nothingHeard: "Không nghe thấy lời nào.",
	noMicrophone: "Trình duyệt chưa cho trang này dùng micro. Hãy cho phép trong cài đặt của trình duyệt cho trang này.",
	speaking: "Đang đọc câu trả lời",
	stopSpeaking: "Dừng",
	play: "Đọc câu trả lời",
	hexFailed: "Lần này Hex không làm được, nên macOS đã chuyển thành chữ.",
	hearing: "Chuyển lời nói thành chữ bằng",
	hearingLine:
		"Cho toàn bộ Pi này. Hex là một chương trình trên máy Mac chạy Pi: dù chọn cách nào, bản ghi âm vẫn ở trên máy đó. Khi Hex không có, chậm hoặc bị lỗi, macOS sẽ làm thay và trang sẽ báo.",
	macos: "macOS",
	hex: "Hex",
	hexMissing: "Không có Hex trong thư mục Applications của máy Mac chạy Pi, nên macOS làm thay.",
	hexBroken: "Có Hex trên máy Mac chạy Pi nhưng không khởi động được, nên macOS làm thay.",
	neither: (why) =>
		`Lần này Hex không làm được, macOS cũng không. ${macosVi[why as keyof typeof macosVi] ?? ""}`.trim(),
	adminOnly: "Chỉ Admin của Pi này đổi được mục này.",
	insecure: "Không có micro ở địa chỉ này: trình duyệt chỉ cho phép qua https, hoặc ngay trên máy chạy Pi.",
	"not-macos": "Không có giọng nói ở đây: máy chạy Pi cần dùng macOS.",
	onlyReads: "Không có micro ở đây: máy chạy Pi cần dùng macOS.",
	"no-voice": "Câu trả lời không được đọc: giọng này chưa được cài trên máy Mac chạy Pi.",
	downloading: "macOS đang tải mô hình giọng nói. Việc này có thể mất vài phút.",
	failed: "Giọng nói không hoạt động trên máy chạy Pi.",
	download: "Tải về",
	downloadLine: "macOS tải mô hình từ Apple và giữ lại cho cả máy Mac.",
	askAdmin: "Admin của Pi này có thể tải về ở đây.",
	voiceOff: "Giọng nói đang tắt trong cài đặt.",
	mayNotSend: "Để nói, bạn cần quyền gửi tin trong phiên này.",
	busy: "Đang có quá nhiều phần được ghi thành chữ hoặc đọc. Hãy thử lại sau giây lát.",
	badRecording: "Đây không phải bản ghi âm từ trang này, hoặc nó quá dài.",
	notWritten: "Không chuyển được bản ghi âm thành chữ.",
	notSpoken: "Không đọc được câu trả lời.",
};

export const messages = voicePlugin.messages<typeof en, "voice">({ en, vi }, "voice");
