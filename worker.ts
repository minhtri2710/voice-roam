// On a session's worker: which messages Talk live sent, and short answers to those that are read aloud. The idea of the short
// answers and parts of the words are from badlogic's pi-roam-voice (see THIRD_PARTY_NOTICES.md).
import { allow, constant, contribute, defineFacet, deny, until } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, LiveDoc, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { voicePlugin } from "./plugin.ts";
import { isHeard, kept, LiveSent } from "./voice/live-sent.ts";

const SHORT = [
	"A person is talking with you by voice now. What they say comes to you as transcribed speech, so expect misheard words,",
	"and your text is read aloud to them sentence by sentence. Answer in a few short, plain sentences, without Markdown,",
	"lists, tables, code or addresses, unless they ask for these in writing; say what matters and offer the details.",
	"Before you use tools, say in one short sentence what you are about to do. This is about how you answer only: do the",
	"work itself as thoroughly as ever.",
].join(" ");

export default defineFacet((host) => {
	contribute(host, voicePlugin.id("short-answers"), (self) => {
		const harness = self.registry(SessionHarness);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: voicePlugin.id("short-answers"),
				sections: [
					// Only while all that the run answers came from Talk live: a typed message, also one that joins it, ends it.
					section("spoken", async ({ conversationId, read }, context) => {
						const inputs = (await read.snapshot(LiveDoc, conversationId, context))?.run?.inputs ?? [];
						for (const id of inputs) {
							const input = await harness.value?.durable.submission(id, context);
							if (!isHeard((await input?.status(context))?.requestId)) return undefined;
						}
						return inputs.length > 0 ? SHORT : undefined;
					}),
				],
			}),
		]);
	});
	host.serve(
		LiveSent,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				entries: async ({ conversation, person, requests }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					return open.durable.commit(async (tx) => {
						const found = [];
						for (const request of requests) {
							const one = await tx.submissionByRequest(conversationId(conversation), kept(person, request));
							if (one?.entry !== undefined) found.push({ request, entry: Number(one.entry) });
						}
						return found;
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("voice: only the server asks this")),
		},
	);
});
