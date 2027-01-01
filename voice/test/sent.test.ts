// What Talk live sent counts as spoken by its own mark, on a real server and session.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type EpochMs, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SettingsKind } from "../../contract.ts";
import { prepare } from "../../test/helpers.ts";
import { Voice } from "../contract.ts";
import { LiveVoice } from "../live-contract.ts";
import { LIVE } from "../live-sent.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? { timeout: 90_000 } : { skip: "needs macOS" };
const TEXT = "Check the build of the shop";

it("reads the answer to what talking live sent, and not to the same words typed", MAC, async (test) => {
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	test.after(() => t.close(context));
	await prepare(t);
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(
		t,
		{
			workspace: pi,
			by: owner,
			script: ["It is green.", "Still green.", "Two jobs run. One waits.", "The report is in.", "Typed."],
		},
		context,
	);
	const session = await t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const args = { workspace: pi, name: "Goat", input: { model }, by };
		return sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args as never, ctx)).workspace,
		);
	}, context);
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
		const conversation = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }), "send")!;
		const voice = await ctx.get(Voice, {});
		/** Whether the answer is read aloud. */
		const reads = async (requestId: string) => {
			const had = await answeredAt();
			await conversation.submit({ parts: [TEXT], whenBusy: "steer", to: "agent", requestId }, ctx);
			while ((await answeredAt()) === had) await sleep(50);
			return (await voice.speak({ session, after: had as EpochMs }, ctx)) !== null;
		};
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		// No word of it was written down: only the mark can tell.
		await live.sends({ request: `${LIVE}1`, turns: [] }, ctx);
		assert.equal(await reads(`${LIVE}1`), true);
		assert.equal(await reads("typed-1"), false);

		await live.begin({ names: [] }, ctx);
		const had = await answeredAt();
		await live.sends({ request: `${LIVE}2`, turns: [] }, ctx);
		await conversation.submit({ parts: [TEXT], whenBusy: "steer", to: "agent", requestId: `${LIVE}2` }, ctx);
		while ((await answeredAt()) === had) await sleep(50);
		/** The newest entry, as the page sees it, or one before it. */
		const newest = async (back = 1) => {
			const { items } = await conversation.entries!({ limit: back }, ctx);
			return Number((items[0] as { id: number }).id);
		};
		const says = async (entry?: number) => (await live.say({ text: "One waits.", entry }, ctx)) !== null;
		const [answer, asked] = [await newest(), await newest(2)];
		// His message is the newest one here, so only the missing entry can be the reason.
		assert.equal(await says(), false, "no entry");
		assert.equal(await says(0), false, "no entry yet");
		assert.equal(await says(1_000_000), false, "an unknown entry");
		const before = await answeredAt();
		await t.host.root(async (root) => {
			const author = { kind: "subagent", conversation: ROOT_MAIN, name: "helper", outcome: "answered" } as const;
			await (await root.get(SessionControl, { session })).send(
				{ text: "I am done.", author, requestId: "report-1" } as never,
				root,
			);
		}, context);
		while ((await answeredAt()) === before) await sleep(50);
		assert.equal(await says(answer), true, "a report came between two sentences");
		assert.equal(await says(asked), true, "and while the answer was still written");
		assert.equal(await says(await newest()), false, "the answer to the report");
		assert.equal(await reads("typed-2"), false);
		assert.equal(await says(await newest()), false, "the answer to a typed message");
	}, context);
	assert.deepEqual(t.errors, []);
});
