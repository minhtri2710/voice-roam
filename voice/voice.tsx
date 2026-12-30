// The microphone and the voice in the message box. What was said goes into its text, never further.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { bool, type SessionId, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CloseIcon,
	ErrorLine,
	Popover,
	type Popup,
	plugin,
	StopCircleIcon,
	useAction,
	useCommand,
	useCommandKeys,
	useMessages,
	usePageSlot,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { voicePlugin } from "../plugin.ts";
import { useSettings } from "../src/use-settings.ts";
import { messages as vieneuMessages } from "../vieneu/messages.ts";
import { useAnswers } from "./answers.ts";
import type { VoiceState } from "./contract.ts";
import { useVoice, type VoiceHeld } from "./held.ts";
import { SpokenLanguage } from "./language.tsx";
import { messages as chatMessages } from "./line-messages.ts";
import { type Live, type LiveEnd, useLive, useNames } from "./live.ts";
import { TalkLiveKey } from "./live-key.ts";
import { liveMessages } from "./live-messages.ts";
import { LivePanel, stateOf, TOLD_MS } from "./live-panel.tsx";
import { messages } from "./messages.ts";
import { hasMicrophone } from "./record.ts";
import { useTalking } from "./talking.ts";
import styles from "./voice.module.css";
import { Wave } from "./wave.tsx";

/** `onText`: puts a transcript into the composer's draft, which only the person sends. */
export type VoiceProps = { readonly session: SessionId; readonly onText: (text: string) => void };

const AGAIN_MS = 3_000;
/** Between the two presses of a double click. */
const DOUBLE_MS = 600;
const PRESS = [
	"pointerdown",
	"touchstart",
	"mousedown",
	"pointerup",
	"touchend",
	"mouseup",
	"click",
	"dblclick",
] as const;
/**
 * To be called in a press that closes the details: the second press of a double click reaches nothing that lay behind
 * them, such as an approval, also when a busy page hears of it later. A key is no such press.
 */
function takeSecondPress({ timeStamp }: { readonly timeStamp: number }): void {
	let isSecond = false;
	const take = (event: Event) => {
		if (event.type === "pointerdown") {
			isSecond = event.timeStamp - timeStamp <= DOUBLE_MS;
			if (!isSecond) for (const type of PRESS) window.removeEventListener(type, take, true);
		}
		if (!isSecond || (event.type === "click" && (event as globalThis.MouseEvent).detail === 0)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
	for (const type of PRESS) window.addEventListener(type, take, { capture: true, passive: false });
}
/** Who hears the reader, as they were last told on this device. */
export const Told = plugin(voicePlugin.name).pageSlot<string>("voice-told", {
	initial: "",
	stored: { version: 1, schema: str({ max: 20 }) },
});

/** By session: the reader was told that talking live sends by itself there. */
const Warned = plugin(voicePlugin.name).pageSlot<boolean>("voice-warned", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** Why talking live ended, by session: told also once voice is off altogether, or back on the page after it was gone. */
const Ended = plugin(voicePlugin.name).pageSlot<LiveEnd | undefined>("voice-ended", { initial: undefined });

/** Why it ended goes by itself, once the reader had it before him for a while. */
function useGone(ended: LiveEnd | undefined, onEnded: (why: undefined) => void, isRead = false) {
	useEffect(() => {
		if (ended === undefined || isRead) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const look = () => {
			clearTimeout(timer);
			if (document.visibilityState === "visible") timer = setTimeout(() => onEnded(undefined), TOLD_MS);
		};
		look();
		document.addEventListener("visibilitychange", look);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", look);
		};
	}, [ended, onEnded, isRead]);
}

/**
 * `popup`, with a way to open it from a command. Pi runs one picked in its menu just before the menu's own step back in
 * the history lands, and that step closes every popup: closed so on the same page, it opens again, once.
 */
function useAsked(popup: Popup): readonly [Popup, () => void] {
	const asked = useRef<string>(undefined);
	const { open, onOpenChange } = popup;
	useLayoutEffect(() => {
		if (open || asked.current === undefined) return;
		const isHere = asked.current === location.href;
		asked.current = undefined;
		if (isHere) onOpenChange(true);
	}, [open, onOpenChange]);
	const changed: Popup["onOpenChange"] = (next, details) => {
		asked.current = undefined;
		onOpenChange(next, details);
	};
	const ask = () => {
		onOpenChange(true);
		asked.current = location.href;
	};
	return [{ ...popup, onOpenChange: changed }, ask];
}

export function VoicePart(props: VoiceProps) {
	return <SessionVoice key={props.session} {...props} />;
}

function SessionVoice({ session, onText }: VoiceProps) {
	const held = useVoice();
	const { overlap } = useAction(held);
	const { t } = useMessages(messages);
	const { t: l } = useMessages(liveMessages);
	const [state, setState] = useState<VoiceState>();
	const [ended, setEnded] = usePageSlot(Ended, session);
	const looks = useRef(0);
	const look = useCallback(async () => {
		const mine = ++looks.current;
		const result = await overlap((ctx) => held!.plain.check({ session }, ctx));
		// Only the last one asked counts: another may take longer and tell of settings that were changed since.
		if (result.kind === "done" && looks.current === mine) setState(result.value);
	}, [held, overlap, session]);
	const set = useSettings(session as unknown as WorkspaceId);
	// Read before the settings are there too: Pi warns of what a page holds and never reads.
	const hex = held?.data.hex;
	const vieneu = held?.data.vieneu;
	const chosen = set && `${set.listen} ${set.speak} ${set.language} ${hex} ${vieneu}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: other settings ask for another look
	useEffect(() => {
		if (held !== undefined) void look();
	}, [held, look, chosen]);
	useEffect(() => {
		if (state?.listen !== "downloading") return;
		const timer = setTimeout(() => void look(), AGAIN_MS);
		return () => clearTimeout(timer);
	}, [state, look]);
	const isOff = state?.listen === "off" && state.speak === "off";
	useGone(isOff ? ended : undefined, setEnded);
	// Nothing there could clear it: it goes with the chat, and doesn't come back.
	useEffect(() => (isOff ? () => setEnded(undefined) : undefined), [isOff, setEnded]);
	if (held === undefined || state === undefined) return null;
	if (isOff)
		return ended === undefined ? null : (
			<section aria-label={t("voice")} className={styles.voice} data-voice="off">
				<output className={styles.quiet}>{l(ended)}</output>
			</section>
		);
	return <Shown ended={ended} held={held} onEnded={setEnded} onText={onText} session={session} state={state} />;
}

type ShownProps = VoiceProps & {
	readonly held: VoiceHeld;
	readonly state: VoiceState;
	readonly ended: LiveEnd | undefined;
	readonly onEnded: (why: LiveEnd | undefined) => void;
};

/** One line high in the message box: what happens now in a few words, and the button. The rest is in its details. */
function Shown({ held, state, session, ended, onEnded, onText }: ShownProps) {
	const { t } = useMessages(messages);
	const { t: l } = useMessages(liveMessages);
	const [talking, setTalking] = useState(false);
	const { listen, speak, hex, language } = state;
	const canTalk = listen === "ready" && state.maySend && hasMicrophone();
	const speaks = speak === "ready";
	const live = useLive({ session, language, speaks, hex, canTalk, ended, onEnded, onText, onLive: setTalking });
	const { forget } = live;
	const onTalking = useCallback(
		(on: boolean) => {
			setTalking(on);
			if (on) forget();
		},
		[forget],
	);
	const popup = usePopup();
	useGone(ended, onEnded, popup.open);
	const row = useRef<HTMLElement>(null);
	const open = () => popup.onOpenChange(true);
	const line = (text: string) => <Line onOpen={open}>{text}</Line>;
	const over = ended === undefined ? null : line(l(ended));
	const noVoice = (
		<>
			{speak === "ready" || speak === "off" || speak === listen ? null : <p className={styles.quiet}>{t(speak)}</p>}
			<SpokenLanguage at={session as unknown as WorkspaceId} />
		</>
	);
	if (!canTalk && !speaks && ended === undefined) return null;
	return (
		<section aria-label={t("voice")} className={styles.voice} data-voice={listen} ref={row}>
			{speak === "ready" ? (
				<Answers held={held} line={line} quiet={talking || live.talking} session={session} />
			) : null}
			{canTalk && live.isAvailable === undefined ? (
				over
			) : canTalk && live.isAvailable ? (
				<TalkLive hex={hex} line={line} live={live} noVoice={noVoice} popup={popup} row={row} session={session} />
			) : canTalk ? (
				<Talk
					held={held}
					hex={hex}
					line={line}
					noVoice={noVoice}
					live={live}
					onTalking={onTalking}
					onText={onText}
					popup={popup}
					row={row}
					session={session}
				/>
			) : (
				<>
					{over}
					<Details popup={popup} row={row}>
						{noVoice}
					</Details>
				</>
			)}
		</section>
	);
}

type Part = { readonly held: VoiceHeld; readonly session: SessionId };
type Drawn = { readonly line: (text: string) => ReactNode };
type Place = { readonly popup: Popup; readonly row: RefObject<HTMLElement | null> };

/** The few words beside the button; a press shows all there is to say. */
function Line({ onOpen, children }: { readonly onOpen: () => void; readonly children: ReactNode }) {
	return (
		<button aria-haspopup="dialog" className={styles.line} onClick={onOpen} type="button">
			<output>{children}</output>
		</button>
	);
}

/** `asks`: it warns first, so the focus is on the box itself, not on the button that accepts. */
function Details({
	asks = false,
	popup,
	row,
	children,
}: Place & { readonly asks?: boolean; readonly children: ReactNode }) {
	const { t } = useMessages(chatMessages);
	const box = useRef<HTMLDivElement>(null);
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="end" anchor={row} side="top" sideOffset={8}>
					<Popover.Popup
						aria-label={t("details")}
						className={styles.details}
						data-voice-details=""
						initialFocus={asks ? box : undefined}
						ref={box}
					>
						{children}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * Accepts the warning. Only a press that began a moment after it opened counts: the rest of the press that opened it, a
 * double one or a key still held, isn't the reader's yes.
 */
function Accept({ isOpen, onAccept }: { readonly isOpen: boolean; readonly onAccept: (event: MouseEvent) => void }) {
	const { t } = useMessages(chatMessages);
	const opened = useRef(0);
	const began = useRef<number>(undefined);
	useLayoutEffect(() => {
		if (isOpen) opened.current = performance.now();
	}, [isOpen]);
	return (
		<Button
			onClick={(event) => {
				const at = began.current ?? event.timeStamp;
				began.current = undefined;
				if (at - opened.current > DOUBLE_MS) onAccept(event);
			}}
			onKeyDown={(event) => {
				if (event.repeat) event.preventDefault();
				else began.current = event.timeStamp;
			}}
			onPointerDown={({ timeStamp }) => {
				began.current = timeStamp;
			}}
		>
			{t("start")}
		</Button>
	);
}

type TalkProps = Part &
	Drawn &
	Place & {
		readonly live: Live;
		readonly hex: boolean;
		readonly noVoice: ReactNode;
		readonly onText: VoiceProps["onText"];
		readonly onTalking: (talking: boolean) => void;
	};

type TalkLiveProps = Drawn &
	Place & { readonly session: SessionId; readonly live: Live; readonly hex: boolean; readonly noVoice: ReactNode };

function Talk({ held, live, session, onText, onTalking, hex, line, noVoice, popup, row }: TalkProps) {
	const { t } = useMessages(messages);
	const { t: c } = useMessages(chatMessages);
	const { t: l } = useMessages(liveMessages);
	const { phase, seconds, note, hexFailed, error, button, discard } = useTalking({ held, session, onText, onTalking });
	const [told, setTold] = usePageSlot(Told);
	/** A recording clears the reason, but the button goes on recording. */
	const failed = useRef(false);
	if (live.ended === "failed") failed.current = true;
	const hears = hex ? "hex" : "macos";
	/**
	 * Nothing is recorded before the reader was told where it goes, and again when another program hears them; a recording
	 * that runs keeps its button.
	 */
	const isFirst = told !== hears && told !== `live-${hears}` && phase === "idle";
	const name = t(phase === "recording" ? "stopTalking" : "talk");
	const openDetails = () => popup.onOpenChange(true);
	const said = () => {
		if (phase === "starting" || phase === "writing") return t(phase);
		if (error !== undefined) return c("failed");
		// Only here does the button record: the reason is also shown beside one that talks live again.
		if (note === undefined && live.ended === "failed") return `${l("failed")} ${l("records")}`;
		if (note === undefined && live.ended !== undefined) return l(live.ended);
		return note === undefined ? undefined : c(hexFailed ? "hexFailed" : note);
	};
	const words = said();
	return (
		<>
			{phase === "recording" ? (
				<>
					<span className={styles.time} role="timer">
						{t("recording", seconds)}
					</span>
					<IconButton aria-label={t("discard")} hierarchy="tertiary" onClick={discard} title={t("discard")}>
						<CloseIcon />
					</IconButton>
				</>
			) : words === undefined ? null : (
				line(words)
			)}
			<IconButton
				aria-label={name}
				className={styles.talk}
				data-talk={phase}
				hierarchy={phase === "recording" ? "primary" : "tertiary"}
				aria-description={l("more")}
				title={phase === "idle" ? `${name}\n${l("more")}` : name}
				{...(isFirst ? { "aria-haspopup": "dialog", onClick: openDetails } : button)}
				onContextMenu={(event) => {
					event.preventDefault();
					// A finger held on it talks.
					if (phase === "idle") openDetails();
				}}
				onKeyDown={onUp(() => {
					if (phase === "idle") openDetails();
				})}
				aria-busy={phase === "starting" || phase === "writing"}
			>
				{phase === "recording" ? <StopCircleIcon /> : <MicrophoneIcon />}
			</IconButton>
			<Details asks={isFirst} popup={popup} row={row}>
				{isFirst ? (
					<>
						<p>{c("first")}</p>
						<Accept
							isOpen={popup.open}
							onAccept={(event) => {
								setTold(hears);
								takeSecondPress(event);
								popup.onOpenChange(false);
								// As a key does it: an earlier press of the button itself doesn't count here.
								button.onClick({ detail: 0 } as MouseEvent);
							}}
						/>
					</>
				) : (
					<>
						{error === undefined || phase !== "idle" ? null : <ErrorLine text={error} />}
						{note === undefined ? null : <p>{t(note)}</p>}
						{hexFailed && note !== undefined ? <p>{t("hexFailed")}</p> : null}
						{failed.current ? <p>{l("recordsForNow")}</p> : null}
						<p>{l("recordHint")}</p>
						<p className={styles.quiet}>{l(hex ? "recordPrivacyHex" : "recordPrivacy")}</p>
					</>
				)}
				{noVoice}
			</Details>
		</>
	);
}

const onUp = (open: () => void) => (event: KeyboardEvent) => {
	if (event.key !== "ArrowUp") return;
	event.preventDefault();
	open();
};

const HOLD_MS = 500;
/** A finger held on a button calls `open`: Safari on a phone tells a page of no such press. */
function useHold(open: (() => void) | undefined) {
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const held = useRef(false);
	const stop = useCallback(() => clearTimeout(timer.current), []);
	useEffect(() => stop, [stop]);
	return {
		/** Whether the press that ends was such a one. */
		isHeld: () => held.current,
		onPointerDown: ({ pointerType }: PointerEvent) => {
			stop();
			held.current = false;
			if (pointerType !== "touch" || open === undefined) return;
			timer.current = setTimeout(() => {
				held.current = true;
				open();
			}, HOLD_MS);
		},
		onPointerUp: stop,
		onPointerCancel: stop,
	};
}

/** One press talks freely until the next: what was said is sent after a pause, and the answer is read as it comes. */
function TalkLive({ session, live, hex, line, noVoice, popup: given, row }: TalkLiveProps) {
	const [popup, askDetails] = useAsked(given);
	const { t } = useMessages(liveMessages);
	const [told, setTold] = usePageSlot(Told);
	const names = useNames();
	const hears = hex ? "live-hex" : "live-macos";
	const isOn = live.shown !== undefined;
	const [warned, setWarned] = usePageSlot(Warned, session);
	const isFirst = (told !== hears || !warned) && !isOn;
	/** Hex hears only a talk that began with it. */
	const began = useRef(hex);
	if (!isOn) began.current = hex;
	const privacy = t(hex && began.current ? "privacyHex" : "privacy");
	const name = live.shown === undefined ? t("talk") : `${t("end")}. ${t(stateOf(live.shown))}`;
	const openDetails = () => popup.onOpenChange(true);
	const { isHeld, ...hold } = useHold(isOn ? undefined : openDetails);
	const turnedAt = useRef(Number.NEGATIVE_INFINITY);
	const press = (at: number) => {
		if (isFirst) return openDetails();
		// The second click of a double click takes nothing back: neither the start nor the end.
		if (at - turnedAt.current <= DOUBLE_MS) return;
		turnedAt.current = at;
		if (isOn) live.end();
		else void live.start(names);
	};
	useCommand(TalkLiveKey, () => (isFirst ? askDetails() : press(performance.now())));
	const keys = useCommandKeys(TalkLiveKey);
	return (
		<>
			{live.shown === undefined ? (
				live.ended === undefined ? null : (
					line(t(live.ended))
				)
			) : (
				<LivePanel
					instead={live.instead}
					line={line}
					onEnd={live.end}
					onUnseen={live.unseen}
					row={row}
					shown={live.shown}
				/>
			)}
			{live.shown === undefined ? null : (
				<IconButton
					aria-hidden={!live.shown.reads}
					aria-label={t("stopReading")}
					className={`${styles.talk} ${styles.stop}`}
					data-reads={live.shown.reads ? "" : undefined}
					data-stop-reading=""
					hierarchy="tertiary"
					onClick={live.shown.reads ? live.interrupt : undefined}
					tabIndex={live.shown.reads ? 0 : -1}
					title={live.shown.reads ? t("stopReading") : undefined}
				>
					<StopCircleIcon />
				</IconButton>
			)}
			<IconButton
				aria-label={name}
				aria-description={t("more")}
				aria-pressed={isOn}
				className={styles.talk}
				data-talk={isOn ? "live" : "idle"}
				hierarchy="tertiary"
				{...hold}
				onClick={({ detail, timeStamp }) => {
					// The finger that opened the details lets go; a key is no finger.
					if (detail === 0 || !isHeld()) press(timeStamp);
				}}
				onContextMenu={(event) => {
					event.preventDefault();
					// A finger held on it while it is on asks nothing.
					const { pointerType } = event.nativeEvent as unknown as { pointerType?: string };
					if (!isOn || pointerType !== "touch") openDetails();
				}}
				onKeyDown={onUp(openDetails)}
				title={`${name}${keys === null ? "" : ` (${keys})`}\n${t("more")}`}
			>
				{live.shown === undefined ? <MicrophoneIcon /> : <Wave live={live.shown.live} loudness={live.loudness} />}
			</IconButton>
			<Details asks={isFirst} popup={popup} row={row}>
				{isFirst ? (
					<>
						{told === hears ? null : <p>{t("first")}</p>}
						{warned ? null : <p>{t("warning")}</p>}
						{told === hears ? null : <p className={styles.quiet}>{privacy}</p>}
						<Accept
							isOpen={popup.open}
							onAccept={(event) => {
								setTold(hears);
								setWarned(true);
								takeSecondPress(event);
								popup.onOpenChange(false);
								void live.start(names);
							}}
						/>
					</>
				) : (
					<>
						{live.ended === undefined ? null : <p>{t(live.ended === "off" ? "offMore" : live.ended)}</p>}
						{live.shown?.note === undefined ? null : <p>{t(live.shown.note)}</p>}
						{live.shown?.unread ? <p>{t("notRead")}</p> : null}
						{live.instead === undefined ? null : (
							<p>{t(live.instead === "none" ? "noVoiceMore" : "byMacosMore")}</p>
						)}
						<p>{t("hint")}</p>
						<p className={styles.quiet}>{privacy}</p>
					</>
				)}
				{noVoice}
			</Details>
		</>
	);
}

/** Speaks each answer that finishes while the chat is open, but not into an open microphone. */
function Answers({ held, session, quiet, line }: Part & Drawn & { readonly quiet: boolean }) {
	const { t } = useMessages(messages);
	const { t: c } = useMessages(chatMessages);
	const { t: v } = useMessages(vieneuMessages);
	const { playing, instead, error, play, stop } = useAnswers({ held, session, quiet });
	if (playing === undefined) return error === undefined ? null : line(c("notSpoken"));
	return (
		<span className={styles.speaking} data-speaking={playing}>
			{playing === "playing" ? (
				<output className={styles.time}>{instead ? v("instead") : t("speaking")}</output>
			) : (
				<Button density="compact" hierarchy="secondary" onClick={play}>
					{t("play")}
				</Button>
			)}
			<IconButton aria-label={t("stopSpeaking")} hierarchy="tertiary" onClick={stop} title={t("stopSpeaking")}>
				<StopCircleIcon />
			</IconButton>
		</span>
	);
}

/** Lucide's microphone, see ../THIRD_PARTY_NOTICES.md. */
function MicrophoneIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1em"
			stroke="currentColor"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1em"
		>
			<path d="M12 19v3M19 10v2a7 7 0 0 1-14 0v-2" strokeLinecap="round" />
			<rect height="13" rx="3" width="6" x="9" y="2" />
		</svg>
	);
}
