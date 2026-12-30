// The line that says who reads in place of VieNeu: for a while, once in a talk, and after what is told already. To run it:
// node --import ./test/register.mjs --test voice/test/live-panel.test.tsx
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { LivePanel, TOLD_MS } from "../live-panel.tsx";

type Now = { instead: "macos" | "none" | undefined; note: "notSent" | undefined; unread?: number };
const said = () => document.body.textContent ?? "";
const SOON = { timeout: TOLD_MS + 4_000 };

it("says once in a talk that Linh reads, or that nobody can", { timeout: 60_000 }, async () => {
	const on = await componentPage({ as: "owner" });
	let tell: ((now: Now) => void) | undefined;
	function Panel() {
		const [{ instead, note, unread = 0 }, setNow] = useState<Now>({ instead: undefined, note: undefined });
		tell = setNow;
		const shown = { live: "speaking", words: "", over: false, reads: true, note, unread } as const;
		const nothing = () => {};
		return (
			<LivePanel
				instead={instead}
				line={(text) => <p>{text}</p>}
				onEnd={nothing}
				onUnseen={nothing}
				row={{ current: null }}
				shown={shown}
			/>
		);
	}
	on.render(<Panel />);
	await on.loaded();
	tell!({ instead: "macos", note: "notSent" });
	await waitFor(() => assert.match(said(), /Not sent/));
	assert.doesNotMatch(said(), /Linh/, "one line at a time");
	await waitFor(() => assert.match(said(), /Read by Linh, not VieNeu/), SOON);
	await waitFor(() => assert.doesNotMatch(said(), /Linh/), SOON);
	tell!({ instead: "macos", note: undefined });
	await on.loaded();
	assert.doesNotMatch(said(), /Linh/, "once");
	tell!({ instead: undefined, note: undefined });
	await on.loaded();
	tell!({ instead: "none", note: undefined });
	await waitFor(() => assert.match(said(), /Not read aloud, a voice is missing/));
	const isUnread = /Part of this answer wasn't read aloud/;
	tell!({ instead: undefined, note: "notSent", unread: 1 });
	await waitFor(() => assert.match(said(), /Not sent/));
	assert.doesNotMatch(said(), isUnread);
	await waitFor(() => assert.match(said(), isUnread), SOON);
	await waitFor(() => assert.doesNotMatch(said(), isUnread), SOON);
	tell!({ instead: undefined, note: "notSent", unread: 2 });
	await waitFor(() => assert.match(said(), isUnread));
	tell!({ instead: undefined, note: undefined, unread: 0 });
	await waitFor(() => assert.doesNotMatch(said(), isUnread));
});
