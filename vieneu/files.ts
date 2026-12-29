// What VieNeu is fetched from: a fixed version of each file, by its size and SHA-256. Anything else is refused.
export type Content = { readonly bytes: number; readonly sha256: string };
export type Part = Content & { readonly url: string };
/** `program`: the archive with the program (`inside`) and its speakers. */
export type Parts = {
	readonly program: Part & { readonly inside: Content };
	readonly model: Part;
	readonly words: Part;
	readonly speakers: Content;
};
/** Where a test's server finds the parts of its stand-in: only code that runs in Pi's own process can put them there. */
export const STAND_IN = Symbol.for("beowulf.voice/vieneu-parts");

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
/** The same in every archive. */
const SPEAKERS: Content = {
	bytes: 241_066,
	sha256: "c3afd69af5602cee29f9c29e6b45088aae96a47148139dbc4fcd1f9e1d09a79e",
};
/** By Node's names of a system and its processor. */
const PROGRAMS: Readonly<Record<string, Parts["program"]>> = {
	"darwin-arm64": {
		url: `${RELEASE}/vieneu-macos-arm64.tar.gz`,
		bytes: 13_064_702,
		sha256: "3b3bfd1f91216053a8e8fc42df4d4283537ec5fc56fd5cd152c68b287b3ba000",
		inside: { bytes: 13_921_856, sha256: "9b3fa290671b08ee5820500d94165a878f200021315826a9e6cd592bd8cfcbc9" },
	},
	"darwin-x64": {
		url: `${RELEASE}/vieneu-macos-x86_64.tar.gz`,
		bytes: 14_429_470,
		sha256: "8a7a3c345bd61aaf1d4e90129efab9a9d4277ab6084730c21cdac445d0b4fc89",
		inside: { bytes: 15_006_520, sha256: "3a0da98ce8b903200fdc1c50930eb18266dbca3a91c13b1e13be400a4d50049e" },
	},
	"linux-arm64": {
		url: `${RELEASE}/vieneu-linux-arm64.tar.gz`,
		bytes: 16_094_608,
		sha256: "8ef62e2daf77f5139ab1fd66a20347827ae634af3768cdca79c414889d80d241",
		inside: { bytes: 13_537_080, sha256: "b6f275a26afc7e4d8a76f86db9f88721e4d752d998172ff9f3cf70070f69575d" },
	},
	"linux-x64": {
		url: `${RELEASE}/vieneu-linux-x86_64.tar.gz`,
		bytes: 17_871_292,
		sha256: "1388cd14ff746dd03c66ecc4c476dfe82ece663bac98a085bf3e64e357c6e9b0",
		inside: { bytes: 16_487_176, sha256: "e667888c6a38d9546742de1829a1ca07817300c5d89ce68ff19bb6c5d86bb838" },
	},
	"win32-x64": {
		url: `${RELEASE}/vieneu-windows-x86_64.zip`,
		bytes: 13_517_678,
		sha256: "423584f9bcc2980082a29f7d098656a8e3cd611370a0b3bd26f3bf688db1f360",
		inside: { bytes: 18_273_792, sha256: "4d13ca3177699b7363979802bfa9e049a57564a88dc85e26c672da92039b3d38" },
	},
};

/** Undefined where there is no ready program. */
export function partsFor(platform: string, arch: string): Parts | undefined {
	const program = PROGRAMS[`${platform}-${arch}`];
	return program && { program, model: MODEL, words: WORDS, speakers: SPEAKERS };
}
