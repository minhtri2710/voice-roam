// Sound from the server for the page to play: VieNeu's is a WAV, macOS's an MPEG-4 file.
export function audioOf(sound: Uint8Array): HTMLAudioElement {
	const type = new TextDecoder("latin1").decode(sound.subarray(0, 4)) === "RIFF" ? "audio/wav" : "audio/mp4";
	return new Audio(URL.createObjectURL(new Blob([sound as Uint8Array<ArrayBuffer>], { type })));
}
