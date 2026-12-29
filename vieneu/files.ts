// What VieNeu is fetched from: a fixed version of each file, by its size and SHA-256. Anything else is refused.
export type Part = { readonly url: string; readonly bytes: number; readonly sha256: string };
/** `program`: the archive with the program and its speakers. */
export type Parts = { readonly program: Part; readonly model: Part; readonly words: Part };

export const VERSION = "0.2.8";
const RELEASE = `https://github.com/vuisme/VieNeu-TTS-Rust/releases/download/v${VERSION}`;
const MODEL: Part = {
	url: "https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo/resolve/b5daee790bf7f94da74232259b4d8388dd2b80a7/gguf/vieneu-v3-turbo-q8_0.gguf",
	bytes: 187_917_664,
	sha256: "a60569e5d7dd6f24cbb7bb2e7c472bb988ad19563a4e78f0cc67cc53fd189bb4",
};
const WORDS: Part = {
	url: "https://github.com/pnnbao97/sea-g2p/releases/download/v0.11.0/sea_g2p.bin",
	bytes: 62_829_820,
	sha256: "4346e690d0711ebc5231e7a42c5c88aaf6e40377e894b4617c018fd81c6f4096",
};
/** By Node's names of a system and its processor. */
const PROGRAMS: Readonly<Record<string, Part>> = {
	"darwin-arm64": {
		url: `${RELEASE}/vieneu-macos-arm64.tar.gz`,
		bytes: 13_064_702,
		sha256: "3b3bfd1f91216053a8e8fc42df4d4283537ec5fc56fd5cd152c68b287b3ba000",
	},
	"darwin-x64": {
		url: `${RELEASE}/vieneu-macos-x86_64.tar.gz`,
		bytes: 14_429_470,
		sha256: "8a7a3c345bd61aaf1d4e90129efab9a9d4277ab6084730c21cdac445d0b4fc89",
	},
	"linux-arm64": {
		url: `${RELEASE}/vieneu-linux-arm64.tar.gz`,
		bytes: 16_094_608,
		sha256: "8ef62e2daf77f5139ab1fd66a20347827ae634af3768cdca79c414889d80d241",
	},
	"linux-x64": {
		url: `${RELEASE}/vieneu-linux-x86_64.tar.gz`,
		bytes: 17_871_292,
		sha256: "1388cd14ff746dd03c66ecc4c476dfe82ece663bac98a085bf3e64e357c6e9b0",
	},
	"win32-x64": {
		url: `${RELEASE}/vieneu-windows-x86_64.zip`,
		bytes: 13_517_678,
		sha256: "423584f9bcc2980082a29f7d098656a8e3cd611370a0b3bd26f3bf688db1f360",
	},
};

/** Undefined where there is no ready program. */
export function partsFor(platform: string, arch: string): Parts | undefined {
	const program = PROGRAMS[`${platform}-${arch}`];
	return program && { program, model: MODEL, words: WORDS };
}
