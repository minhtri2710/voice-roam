// Voice in the message box of every session: one microphone and one reader on a page, in the message box drawn last, such as
// that of a sheet over the page.
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo } from "react";
import { voicePlugin } from "../plugin.ts";
import { useIsOurs } from "../takeover/page.ts";
import { useSummary } from "./summary.ts";
import { VoicePart, type VoiceProps } from "./voice.tsx";

/** The message boxes that could have it, in the order they came. */
const Boxes = plugin(voicePlugin.name).pageSlot<readonly string[]>("voice-boxes", { initial: [] });

export function Microphone({ where: { session, conversation }, insert }: ComposerButtonProps) {
	const isOurs = useIsOurs();
	return !isOurs || session === undefined ? null : (
		<OfMain conversation={conversation} onText={insert} session={session} />
	);
}

/** A subagent's message box has none: what is read aloud is what the session itself answers. */
function OfMain({
	conversation,
	...props
}: VoiceProps & { readonly conversation: ComposerButtonProps["where"]["conversation"] }) {
	const main = useSummary(props.session as SessionId)?.main;
	return main === undefined || main !== conversation ? null : <OnlyOne {...props} />;
}

function OnlyOne(props: VoiceProps) {
	const [boxes, setBoxes] = usePageSlot(Boxes);
	const box = useMemo(() => uuidv7(), []);
	useEffect(() => {
		setBoxes((now) => [...now, box]);
		return () => setBoxes((now) => now.filter((one) => one !== box));
	}, [box, setBoxes]);
	return boxes.at(-1) === box ? <VoicePart {...props} /> : null;
}
