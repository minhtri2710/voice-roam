// The agent is asked for short answers only while somebody talks live and hears them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ROOT_CONVERSATION, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { ShortAnswers } from "../short-contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

it("asks for short answers while the page holds it, and no longer", { timeout: 60_000 }, async (test) => {
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	test.after(() => t.close(context));
	const h = await testHarness(t, { plugins: [ROOT] }, context);
	test.after(() => h.close(context));
	const asked = async (session = h.session, conversation = ROOT_CONVERSATION) => {
		h.respond([fauxAssistantMessage([fauxText("Yes.")])]);
		await h.ask("Is it green?", context);
		return { session, conversation, spoken: h.sections().get("spoken") };
	};
	const { session, conversation, spoken } = await asked();
	assert.equal(spoken, undefined);
	await h.host.root(async (ctx) => {
		await ctx.get(ShortAnswers, { session, conversation });
		assert.match((await asked()).spoken ?? "", /talking with you by voice/);
	}, context);
	assert.equal((await asked()).spoken, undefined);
	assert.deepEqual([h.errors, t.errors], [[], []]);
});
