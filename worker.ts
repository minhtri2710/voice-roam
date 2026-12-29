// On a session's worker: while somebody talks live there and hears the answers, its agent is asked for short ones. The idea
// and parts of the words are from badlogic's pi-roam-voice (see THIRD_PARTY_NOTICES.md).
import { defineFacet, untilAborted } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { voicePlugin } from "./plugin.ts";
import { ShortAnswers } from "./voice/short-contract.ts";

const SHORT = [
	"A person is talking with you by voice now. What they say comes to you as transcribed speech, so expect misheard words,",
	"and your text is read aloud to them sentence by sentence. Answer in a few short, plain sentences, without Markdown,",
	"lists, tables, code or addresses, unless they ask for these in writing; say what matters and offer the details.",
	"Before you use tools, say in one short sentence what you are about to do. This is about how you answer only: do the",
	"work itself as thoroughly as ever.",
].join(" ");

export default defineFacet((host, self) => {
	const talks = new Set<{ readonly conversation: string }>();
	const isHeard = (id: string) => [...talks].some(({ conversation }) => conversation === id);
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: voicePlugin.id("short-answers"),
			sections: [section("spoken", ({ conversationId }) => (isHeard(String(conversationId)) ? SHORT : undefined))],
		}),
	]);
	host.serve(
		ShortAnswers,
		({ conversation }, _principal, { granted }, self) => {
			const talk = { conversation: String(conversation) };
			self.onLive(async (ctx) => {
				if (!granted.has("send")) return;
				talks.add(talk);
				try {
					await untilAborted(ctx);
				} finally {
					talks.delete(talk);
				}
			});
			return {};
		},
		{ admit: admitBySessionAccess(ShortAnswers) },
	);
});
