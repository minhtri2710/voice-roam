// A decision card a person answers while they talk live counts as spoken, by its message's own mark, on a real server and
// session with a stand-in for the Inbox.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SettingsKind } from "../../contract.ts";
import { prepare } from "../../test/helpers.ts";
import { standInInbox } from "../../test/inbox.ts";
import { LiveVoice } from "../live-contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? { timeout: 90_000 } : { skip: "needs macOS" };
type Told = (args: Record<string, string>, ctx: unknown) => Promise<null>;
type StandIn = { readonly ask: Told; readonly answer: Told };
const TEXT = 'Answer to the decision card "The cart":\n\n1: Yes';

it(
	"reads the answer to a card its reader answered in the talk, and to no typed message or other's card",
	MAC,
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "voice-cards-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const inbox = join(folder, "inbox");
		await standInInbox(inbox);
		const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER, inbox] }, context);
		test.after(() => t.close(context));
		await prepare(t);
		const { Cards } = await import(join(inbox, "contract.ts"));
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = ["One.", "Two.", "Three.", "Four.", "Five."];
		const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
		const session = await t.host.root(async (ctx) => {
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const args = { workspace: pi, name: "Goat", input: { model }, by };
			return sessionOf(
				(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args as never, ctx)).workspace,
			);
		}, context);
		const kim = await person(t, { name: "Kim", in: [session as never], role: "editor" }, context);
		const thing = await t.host.root(
			async (ctx) =>
				until(
					(await ctx.get(OneThing, { kind: SettingsKind.name })).thing,
					(id) => id !== "",
					within("the settings", ctx),
				),
			context,
		);
		const answeredAt = () =>
			t.host.root(
				async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({}, ctx)).answers.at(-1)?.at ?? 0,
				context,
			);
		await (await t.client(owner, context)).root(async (ctx) => {
			const settings = withTicks(
				await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never }),
				"edit",
			)!;
			await settings.set({ listen: true, speak: true, language: "en", answers: "spoken" }, ctx);
			const conversation = withTicks(
				await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }),
				"send",
			)!;
			/** The entries of the message that `send` sends and of the answer to it. */
			const answered = async (send: () => Promise<unknown>) => {
				const had = await answeredAt();
				await send();
				while ((await answeredAt()) === had) await sleep(50);
				const { items } = await conversation.entries!({ limit: 2 }, ctx);
				return items.map((entry) => Number((entry as { id: number }).id)) as [number, number];
			};
			const typed = (requestId: string) =>
				answered(() => conversation.submit({ parts: [TEXT], whenBusy: "steer", to: "agent", requestId }, ctx));
			const card = (request: string, { person, name }: Pick<PagePerson, "person" | "name">) =>
				answered(() =>
					t.host.root(async (root) => {
						const cards = (await root.get(Cards, { session })) as unknown as StandIn;
						await cards.ask({ request }, root);
						await cards.answer({ request, person, name, text: TEXT }, root);
					}, context),
				);
			const live = await ctx.get(LiveVoice, { session, tab: "one" });
			const says = async (entry: number) => (await live.say({ text: "One waits.", entry }, ctx)) !== null;

			const [before, toBefore] = await card("first", owner);
			await assert.rejects(live.cards({ entries: [before] }, ctx), /over/, "nobody talks");
			await live.begin({ names: [] }, ctx);
			assert.equal(await says(toBefore), false, "answered before the talk");

			const [his, answer] = await card("second", owner);
			assert.equal(await says(answer), false, "not told by a page yet");
			assert.deepEqual(await live.cards({ entries: [his, answer, 1_000_000] }, ctx), [his]);
			assert.deepEqual(
				[await says(his), await says(answer)],
				[true, true],
				"while it is written, and once it is there",
			);

			const [message, toTyped] = await typed("beowulf.inbox:second");
			assert.deepEqual(await live.cards({ entries: [his, message] }, ctx), [his], "the same words, typed");
			assert.equal(await says(toTyped), false);

			const [others, toOthers] = await card("third", { person: kim.person, name: "Kim" });
			assert.deepEqual(await live.cards({ entries: [others] }, ctx), [], "another person's");
			assert.equal(await says(toOthers), false);
			await live.end(ctx);
		}, context);
		assert.deepEqual(t.errors, []);
	},
);
