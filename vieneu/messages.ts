// What the settings say about VieNeu.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "../plugin.ts";

const en = {
	voice: "Vietnamese voice",
	voiceLine: "For this whole Pi. When VieNeu is missing, slow or fails, macOS reads with Linh and the page says so.",
	macos: "Linh (macOS)",
	vieneu: "VieNeu",
	live: "Talk live still speaks with Linh. VieNeu reads finished answers only.",
	gone: "VieNeu is chosen but can't be used now, so Linh reads.",
	speaker: "Speaker",
	speakerLabel: (name: string, male: boolean, region: string) =>
		`${name} (${male ? "male" : "female"}, ${{ north: "north", middle: "central", south: "south" }[region] ?? ""})`,
	sample: "Hear a sample",
	sampleAgain: "The browser didn't play it. Press once more.",
	sampleFailed: "The sample couldn't be spoken. Try again in a moment.",
	fetch: "Get VieNeu, a more natural Vietnamese voice",
	fetchLine: (mb: number) =>
		`Fetches ${mb} MB: the program VieNeu-TTS-Rust 0.2.8 and a word list from GitHub (vuisme, pnnbao97), and the model VieNeu-TTS-v3-Turbo from Hugging Face (pnnbao-ump). All three are under the licence Apache-2.0. Whether all the people whose voices it imitates agreed is disputed. It runs on this machine only and needs about 0.75 GB of memory while it speaks.`,
	fetching: "Getting VieNeu…",
	progress: (part: string, mb: number, of: number) =>
		`${{ program: "Program", model: "Model", words: "Word list" }[part] ?? ""}: ${mb} of ${of} MB`,
	stop: "Stop",
	remove: "Remove VieNeu from this machine",
	unavailable: "VieNeu has no ready program for the system Pi runs on.",
	askAdmin: "An Admin of this Pi can get VieNeu here, a more natural Vietnamese voice.",
	adminOnly: "Only an Admin of this Pi can change this.",
	missing: "VieNeu isn't on this machine.",
	noSpeaker: "VieNeu has no such speaker.",
	network: "VieNeu couldn't be fetched. Check the connection of the machine Pi runs on, then try again.",
	changed: "A file of VieNeu isn't the one Voice knows, so VieNeu isn't used. You can get it again.",
	start: "VieNeu doesn't start on this machine, so what was fetched wasn't kept.",
	disk: "VieNeu couldn't be unpacked or kept on this machine. It needs about 0.6 GB of free space while it is fetched.",
	left: "VieNeu couldn't be removed whole. Try again in a moment.",
	speakersFailed: "VieNeu's speakers couldn't be read. Try again in a moment.",
	instead: "Read by Linh, not VieNeu",
};

const vi: CatalogShape<typeof en> = {
	voice: "Giọng tiếng Việt",
	voiceLine:
		"Cho toàn bộ Pi này. Khi VieNeu không có, chậm hoặc bị lỗi, macOS sẽ đọc bằng giọng Linh và trang sẽ báo.",
	macos: "Linh (macOS)",
	vieneu: "VieNeu",
	live: "Nói chuyện trực tiếp vẫn dùng giọng Linh. VieNeu chỉ đọc những câu trả lời đã xong.",
	gone: "Đã chọn VieNeu nhưng hiện không dùng được, nên Linh đọc.",
	speaker: "Người đọc",
	speakerLabel: (name, male, region) =>
		`${name} (${male ? "nam" : "nữ"}, miền ${{ north: "Bắc", middle: "Trung", south: "Nam" }[region] ?? ""})`,
	sample: "Nghe thử",
	sampleAgain: "Trình duyệt chưa phát được. Hãy bấm lần nữa.",
	sampleFailed: "Không đọc được câu mẫu. Hãy thử lại sau giây lát.",
	fetch: "Tải VieNeu, giọng tiếng Việt tự nhiên hơn",
	fetchLine: (mb) =>
		`Tải ${mb} MB: chương trình VieNeu-TTS-Rust 0.2.8 và một danh sách từ trên GitHub (vuisme, pnnbao97), cùng mô hình VieNeu-TTS-v3-Turbo trên Hugging Face (pnnbao-ump). Cả ba đều theo giấy phép Apache-2.0. Còn tranh cãi về việc mọi người có giọng được mô phỏng đã đồng ý hay chưa. VieNeu chỉ chạy trên máy này và cần khoảng 0,75 GB bộ nhớ khi đọc.`,
	fetching: "Đang tải VieNeu…",
	progress: (part, mb, of) =>
		`${{ program: "Chương trình", model: "Mô hình", words: "Danh sách từ" }[part] ?? ""}: ${mb} trên ${of} MB`,
	stop: "Dừng",
	remove: "Xoá VieNeu khỏi máy này",
	unavailable: "VieNeu chưa có chương trình dùng được cho hệ điều hành của máy chạy Pi.",
	askAdmin: "Admin của Pi này có thể tải VieNeu ở đây, một giọng tiếng Việt tự nhiên hơn.",
	adminOnly: "Chỉ Admin của Pi này đổi được mục này.",
	missing: "Không có VieNeu trên máy này.",
	noSpeaker: "VieNeu không có người đọc này.",
	network: "Không tải được VieNeu. Hãy kiểm tra kết nối mạng của máy chạy Pi rồi thử lại.",
	changed: "Một tệp của VieNeu không đúng với tệp mà Voice biết, nên không dùng VieNeu. Bạn có thể tải lại.",
	start: "VieNeu không khởi động được trên máy này, nên không giữ lại những gì vừa tải.",
	disk: "Không giải nén hoặc lưu được VieNeu trên máy này. Khi tải, cần khoảng 0,6 GB dung lượng trống.",
	left: "Chưa xoá được hết VieNeu. Hãy thử lại sau giây lát.",
	speakersFailed: "Không đọc được danh sách người đọc của VieNeu. Hãy thử lại sau giây lát.",
	instead: "Linh đọc thay VieNeu",
};

export const messages = voicePlugin.messages<typeof en, "vieneu">({ en, vi }, "vieneu");
