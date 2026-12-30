// A small plugin in the place of the Inbox, for tests: it writes into a session's conversation what Pi and the Inbox write
// there for a decision card and its answer. Written into a folder of the test's own.
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const CONTRACT = `import { method, obj, plugin, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
export const inbox = plugin("beowulf.inbox");
export const Cards = inbox.remote("stand-in", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		ask: method(obj({ request: str() })),
		answer: method(obj({ request: str(), person: str(), name: str(), text: str() })),
	},
});
`;

const WORKER = `import { allow, constant, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Cards, inbox } from "./contract.ts";
export default defineFacet((host) => {
	host.serve(Cards, (_params, _principal, _admitted, self) => {
		const harness = self.registry(SessionHarness);
		const admit = async (draft, ctx) => {
			const open = await until(harness, (value) => value !== undefined, ctx);
			await open.ready(ctx);
			const conversation = await open.durable.conversation(ROOT_CONVERSATION_ID, ctx);
			await conversation.commit((tx) => conversation.admit(tx, draft), ctx);
			return null;
		};
		return {
			ask: ({ request }, ctx) => admit({
				type: "write",
				requestId: "card:" + request,
				entry: { kind: "pi.things.request", data: { request, toolCall: "one" } },
			}, ctx),
			answer: ({ request, person, name, text }, ctx) => admit({
				...inputDraft({ kind: "person", person, name }, text, []),
				onAbort: "keep",
				whenBusy: "steer",
				requestId: inbox.name + ":" + request,
			}, ctx),
		};
	}, { admit: () => constant(allow({})) });
});
`;

export async function standInInbox(plugin: string): Promise<void> {
	await mkdir(plugin, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	const about = { name: "beowulf.inbox", version: "0.0.1", title: "Inbox", description: "A stand-in for a test." };
	await writeFile(join(plugin, "plugin.json"), JSON.stringify(about));
	await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "inbox", private: true, type: "module" }));
	await writeFile(join(plugin, "contract.ts"), CONTRACT);
	await writeFile(join(plugin, "worker.ts"), WORKER);
}
