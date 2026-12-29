// The Vietnamese voice in the settings of any place: fetched, chosen and removed for the whole Pi, by its Admins.
import {
	ActionRow,
	ErrorLine,
	PageConnection,
	PickRow,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { type Speaker, VieneuVoice } from "./contract.ts";
import { messages } from "./messages.ts";
import { audioOf } from "./sound.ts";

const READ = ["files", "on", "speaker", "talking"] as const;
function useVieneu() {
	const hold = useHeld(VieneuVoice, {}, READ);
	return hold.kind === "ready" ? hold.held : undefined;
}
type Held = NonNullable<ReturnType<typeof useVieneu>>;

/** So long after a press that moves the rows none of them takes another: it may have come under the pointer. */
export const STILL_MS = 800;

export function VieneuRows() {
	const until = useRef(0);
	const guard = (event: SyntheticEvent) => {
		if (performance.now() >= until.current) return;
		event.preventDefault();
		event.stopPropagation();
	};
	const still = () => {
		until.current = performance.now() + STILL_MS;
	};
	return (
		<div
			onClickCapture={guard}
			onMouseDownCapture={guard}
			onPointerDownCapture={guard}
			role="presentation"
			style={{ display: "contents" }}
		>
			<Rows onMoves={still} />
		</div>
	);
}

/** `onMoves`: a press that moves the rows. */
function Rows({ onMoves }: { readonly onMoves: () => void }) {
	const { t } = useMessages(messages);
	const held = useVieneu();
	const action = useAction(held);
	// Apart from the presses: a press while these are still out would be dropped.
	const { overlap, error: notLoaded } = useAction(held);
	const isCut = useRegistry(PageConnection) !== "connected";
	const [mine, setMine] = useState<{ readonly mayChange: boolean; readonly mb: number }>();
	const [speakers, setSpeakers] = useState<readonly Speaker[]>([]);
	const state = held?.data.files?.state;
	useEffect(() => {
		if (held !== undefined)
			void overlap((ctx) => held.plain.mine({}, ctx)).then((result) => {
				if (result.kind === "done") setMine(result.value);
			});
	}, [held, overlap]);
	useEffect(() => {
		if (held !== undefined && state === "ready")
			void overlap((ctx) => held.plain.speakers({}, ctx)).then((result) => {
				if (result.kind === "done") setSpeakers(result.value);
			});
	}, [held, overlap, state]);
	const files = held?.data.files;
	if (held === undefined || mine === undefined || files === undefined || files === null) return null;
	const { mayChange, mb } = mine;
	const { on, talking } = held.data;
	// Without a connection the page wouldn't hear of a talk.
	const isOff = talking || isCut;
	const isReady = state === "ready";
	const error = action.error ?? (isReady ? notLoaded : undefined);
	const speaker = held.data.speaker || speakers.find(({ first }) => first)?.id;
	const pick = (value: string) => void action.run((ctx) => held.plain.choose({ on: value === "vieneu" }, ctx));
	return (
		<>
			{isReady || on ? (
				<RowList>
					<PickRow
						description={mayChange ? t("voiceLine") : `${t("voiceLine")} ${t("adminOnly")}`}
						label={t("voice")}
						options={(["macos", "vieneu"] as const).map((value) => ({ value, label: t(value) }))}
						value={on ? "vieneu" : "macos"}
						{...(mayChange && { onPick: pick })}
					/>
					{isReady && speaker !== undefined && speakers.length > 0 ? (
						<PickRow
							label={t("speaker")}
							options={speakers.map(({ id, name, male, region }) => ({
								value: id,
								label: t("speakerLabel", name, male, region),
							}))}
							value={speaker}
							{...(mayChange && {
								onPick: (value: string) =>
									void action.run((ctx) => held.plain.setSpeaker({ speaker: value }, ctx)),
							})}
						/>
					) : null}
				</RowList>
			) : null}
			{isReady && mayChange && speaker !== undefined ? (
				// Drawn anew when a talk begins: what plays ends, and what is still being made is dropped.
				<Sample held={held} isOff={isOff} key={`${speaker} ${isOff}`} speaker={speaker} talking={talking} />
			) : null}
			{on && !isReady && files.failure !== "changed" ? <RowNote>{t("gone")}</RowNote> : null}
			{state === "unavailable" ? <RowNote>{t("unavailable")}</RowNote> : null}
			{state === "absent" && !mayChange ? <RowNote>{t("askAdmin")}</RowNote> : null}
			{(state === "absent" || state === "fetching") && mayChange ? (
				<>
					<RowList>
						{/* It stays in its place while it runs: else the second click of a double click would hit Stop. */}
						<ActionRow
							disabled={action.pending || state === "fetching"}
							label={t(state === "fetching" ? "fetching" : "fetch")}
							onChoose={() => {
								onMoves();
								void action.run((ctx) => held.plain.fetch({}, ctx));
							}}
						/>
					</RowList>
					<RowNote>{t("fetchLine", mb)}</RowNote>
				</>
			) : null}
			{files.progress === null ? null : (
				<RowNote data={{ "data-vieneu-progress": "" }}>
					{t("progress", files.progress.part, files.progress.mb, files.progress.of)}
				</RowNote>
			)}
			{files.failure === null ? null : <ErrorLine text={t(files.failure)} />}
			{mayChange && (state === "fetching" || files.left) ? (
				<RowList>
					<ActionRow
						danger={state !== "fetching"}
						disabled={action.pending}
						label={t(state === "fetching" ? "stop" : "remove")}
						onChoose={() => {
							onMoves();
							void action.run((ctx) => held.plain.remove({}, ctx));
						}}
					/>
				</RowList>
			) : null}
			{error === undefined ? null : <ErrorLine text={error} />}
		</>
	);
}

type SampleProps = {
	readonly held: Held;
	readonly speaker: string;
	readonly isOff: boolean;
	readonly talking: boolean;
};

/** One sentence by a speaker, made once and then kept for the next press. */
function Sample({ held, speaker, isOff, talking }: SampleProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const audio = useRef<HTMLAudioElement>(undefined);
	const isGone = useRef(false);
	const [isBlocked, setBlocked] = useState(false);
	useEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
			const now = audio.current;
			audio.current = undefined;
			if (now === undefined) return;
			now.pause();
			URL.revokeObjectURL(now.src);
		};
	}, []);
	const hear = async () => {
		if (audio.current === undefined) {
			const result = await action.run((ctx) => held.plain.sample({ speaker }, ctx));
			if (result.kind !== "done" || isGone.current) return;
			audio.current = audioOf(result.value);
		}
		audio.current.currentTime = 0;
		// Some browsers play only right after a press, and making it took a while.
		await audio.current.play().then(
			() => setBlocked(false),
			() => setBlocked(true),
		);
	};
	return (
		<>
			<RowList>
				<ActionRow
					disabled={action.pending || isOff}
					label={t(talking ? "sampleTalking" : "sample")}
					onChoose={() => void hear()}
				/>
			</RowList>
			{isBlocked ? <RowNote>{t("sampleAgain")}</RowNote> : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}
