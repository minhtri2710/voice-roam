// The agent is asked for short answers only in a run that nothing but Talk live's messages started.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { HEARD, kept, LIVE } from "../live-sent.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

it(
	"asks for short answers to what talking live sent and reads, and to nothing else",
	{ timeout: 60_000 },
	async (test) => {
		const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
		test.after(() => t.close(context));
		const h = await testHarness(t, { plugins: [ROOT] }, context);
		test.after(() => h.close(context));
		const { person, name } = await owner(t, context);
		const open = await h.harness(context);
		const submit = (requestId: string) =>
			open.submit(
				undefined,
				{ text: "Is it green?", requestId, author: { kind: "person", person, name }, whenBusy: "steer" },
				context,
			);
		const asked = async (requestId: string) => {
			h.respond([fauxAssistantMessage([fauxText("Yes.")])]);
			await (await open.durable.submission(await submit(requestId), context))!.wait(context);
			return h.sections().get("spoken");
		};
		assert.equal(await asked(kept(person, "typed-1")), undefined);
		assert.match((await asked(kept(person, `${HEARD}1`))) ?? "", /talking with you by voice/);
		assert.equal(await asked(kept(person, "typed-2")), undefined, "the next typed one");
		assert.equal(await asked(kept(person, `${LIVE}1`)), undefined, "not read aloud");
		assert.equal(await asked(`inputs:plugin:${HEARD}2`), undefined, "not a person's");
		assert.deepEqual([h.errors, t.errors], [[], []]);
	},
);
