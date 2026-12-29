// The voice settings of a place, why something doesn't work on this machine, and the takeover from Bots.
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ErrorLine,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import {
	ANSWERS,
	FIRST_SETTINGS,
	LANGUAGES,
	type Settings as SettingsData,
	type SettingsEdit,
	SettingsKind,
} from "../contract.ts";
import { type BOTS_HERE, Takeover } from "../takeover/contract.ts";
import { VieneuRows } from "../vieneu/settings.tsx";
import { type Engine, Voice } from "../voice/contract.ts";
import { HearingRow } from "../voice/hearing.tsx";
import { messages as voiceMessages } from "../voice/messages.ts";
import { hasMicrophone } from "../voice/record.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["settings"] as const;
const VIENEU = ["vieneu"] as const;
const TAKEOVER = ["taken", "alone"] as const;
const AGAIN_MS = 3_000;
type Props = ThingSettingsProps<typeof SettingsKind, typeof SETTINGS_READ>;

export function Settings({ held, readOnly }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const settings = held.data.settings;
	const set = readOnly ? undefined : held.can.edit?.set;
	const save = set && ((next: Static<typeof SettingsEdit>) => void action.run((ctx: Context) => set(next, ctx)));
	return (
		<>
			<FromBots />
			<RowList>
				<SwitchRow
					checked={settings.listen}
					description={t("listenLine")}
					disabled={action.pending}
					label={t("listen")}
					{...(save && { onChange: (listen: boolean) => save({ listen }) })}
				/>
				<SwitchRow
					checked={settings.speak}
					description={t("speakLine")}
					disabled={action.pending}
					label={t("speak")}
					{...(save && { onChange: (speak: boolean) => save({ speak }) })}
				/>
				{settings.speak ? (
					<PickRow
						label={t("answers")}
						options={ANSWERS.map((value) => ({ value, label: t(value) }))}
						value={settings.answers}
						{...(save && { onPick: (answers: SettingsData["answers"]) => save({ answers }) })}
					/>
				) : null}
				<PickRow
					label={t("language")}
					options={LANGUAGES.map((value) => ({ value, label: t(value) }))}
					value={settings.language}
					{...(save && { onPick: (language: SettingsData["language"]) => save({ language }) })}
				/>
				<HearingRow />
			</RowList>
			<Reasons {...settings} />
			{settings.speak && settings.language === "vi" ? <VieneuRows /> : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

/** Why there is no microphone, or no voice, though the settings ask for it. */
function Reasons({ listen, speak, language }: SettingsData) {
	const { t } = useMessages(voiceMessages);
	const hold = useHeld(Voice, {}, VIENEU);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const { overlap } = action;
	const [engine, setEngine] = useState<Engine>();
	const look = useCallback(async () => {
		const result = await overlap((ctx) => held!.plain.engine({ listen, speak, language }, ctx));
		if (result.kind === "done") setEngine(result.value);
	}, [held, overlap, listen, speak, language]);
	const vieneu = held?.data.vieneu;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another voice asks for another look
	useEffect(() => {
		if (held !== undefined) void look();
	}, [held, look, vieneu]);
	useEffect(() => {
		if (engine?.listen !== "downloading") return;
		const timer = setTimeout(() => void look(), AGAIN_MS);
		return () => clearTimeout(timer);
	}, [engine, look]);
	if (held === undefined || engine === undefined) return null;
	const { listen: hears, speak: speaks, detail, canDownload } = engine;
	const download = async () => {
		if ((await action.run((ctx) => held.plain.download({ language }, ctx))).kind === "done") await look();
	};
	return (
		<>
			{hears === "off" || hears === "ready" ? null : (
				<RowNote>{t(hears === "not-macos" && speaks === "ready" ? "onlyReads" : hears)}</RowNote>
			)}
			{hears === "ready" && !hasMicrophone() ? <RowNote>{t("insecure")}</RowNote> : null}
			{speaks === "off" || speaks === "ready" || speaks === hears ? null : <RowNote>{t(speaks)}</RowNote>}
			{hears !== "no-model" ? null : canDownload ? (
				<>
					<RowList>
						<ActionRow disabled={action.pending} label={t("download")} onChoose={() => void download()} />
					</RowList>
					<RowNote>{t("downloadLine")}</RowNote>
				</>
			) : (
				<RowNote>{t("askAdmin")}</RowNote>
			)}
			{detail === "" ? null : <ErrorLine text={detail} />}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

type Here = { readonly bots: (typeof BOTS_HERE)[number]; readonly mayTake: boolean };

function FromBots() {
	const { t } = useMessages(messages);
	const hold = useHeld(Takeover, {}, TAKEOVER);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const { overlap } = action;
	const [here, setHere] = useState<Here>();
	const [failed, setFailed] = useState<string>();
	/** The offer stays in its place once it was made: else the second click of a double click hits the row that moves up. */
	const [offered, setOffered] = useState(false);
	const alone = held?.data.alone;
	// biome-ignore lint/correctness/useExhaustiveDependencies: Bots turned on or off asks for another look
	useEffect(() => {
		if (held === undefined) return;
		void overlap((ctx) => held.plain.look({}, ctx)).then((result) => {
			if (result.kind !== "done") return;
			setHere(result.value);
			if (result.value.bots === "new" && result.value.mayTake && !held.data.taken) setOffered(true);
		});
	}, [held, overlap, alone]);
	if (held === undefined || here === undefined || alone) return null;
	if (here.bots === "old") return <RowNote>{t("oldBots")}</RowNote>;
	if (here.bots === "none" || (held.data.taken && !offered)) return null;
	const take = async () => {
		const result = await action.run((ctx) => held.plain.take({}, ctx));
		if (result.kind === "done") setFailed(result.value.failed?.name);
	};
	return here.mayTake ? (
		<>
			<RowList>
				<ActionRow
					disabled={action.pending || held.data.taken}
					label={t(held.data.taken ? "tookOver" : "takeOver")}
					onChoose={() => void take()}
				/>
			</RowList>
			<RowNote>{t(held.data.taken ? "tookOverLine" : "takeOverLine")}</RowNote>
			{failed === undefined ? null : <ErrorLine text={t("takeOverFailed", failed)} />}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	) : (
		<RowNote>{t("takeOverAdmin")}</RowNote>
	);
}

type MakeFormProps = MakeProps<Static<typeof SettingsEdit>>;

/** Override here: a copy of the settings it replaces. */
export function MakeSettings({ overrides, ...props }: MakeFormProps) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_SETTINGS} />
	) : (
		<MakeCopy {...props} from={overrides} />
	);
}

function MakeCopy({ from, ...props }: MakeFormProps & { from: NonNullable<MakeFormProps["overrides"]> }) {
	const { start } = useOverriddenStart(
		SettingsKind,
		props.workspace,
		from,
		SETTINGS_READ,
		({ settings }) => settings,
		FIRST_SETTINGS,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ onState, start }: MakeFormProps & { start: SettingsData }) {
	const { t } = useMessages(messages);
	useMakeState(onState, () => ({ kind: "ready", input: start }), [start]);
	return <RowNote>{t("makeSettings")}</RowNote>;
}
