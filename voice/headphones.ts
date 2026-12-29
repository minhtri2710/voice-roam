// Whether what is read comes out of headphones: then nothing of it comes back, and the browser's echo canceller would only
// swallow the reader's own voice while it plays. The rule and the names are from badlogic's pi-roam-voice (see
// THIRD_PARTY_NOTICES.md).

/** An audio output as the browser lists it; it has a name only once the page may use the microphone. */
export type Output = { readonly kind: string; readonly deviceId: string; readonly label: string };

const WORN = /head ?phones?|ear ?phones?|headset|ear ?buds?|airpods|in-ear|kopfh[oö]rer|tai nghe/i;

/** For the output that is used, the default one. False where the browser lists none or gives no name. */
export function isWorn(devices: readonly Output[]): boolean {
	const outputs = devices.filter(({ kind }) => kind === "audiooutput");
	const used = outputs.find(({ deviceId }) => deviceId === "default") ?? outputs[0];
	return used !== undefined && WORN.test(used.label);
}
