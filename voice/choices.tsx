import type { ReactNode } from "react";
import styles from "./choices.module.css";

/** One of a few, each a button showing what it is. */
export function Choices<V extends string>({
	label,
	options,
	value,
	onPick,
	name,
	children,
}: {
	readonly label: string;
	readonly options: readonly V[];
	readonly value: string;
	readonly onPick: (value: V) => void;
	readonly name: (option: V) => string;
	readonly children: (option: V) => ReactNode;
}) {
	return (
		<fieldset className={styles.choices}>
			<legend className={styles.label}>{label}</legend>
			{options.map((option) => (
				<button
					aria-label={name(option)}
					aria-pressed={option === value}
					className={styles.choice}
					key={option}
					onClick={() => onPick(option)}
					title={name(option)}
					type="button"
				>
					{children(option)}
				</button>
			))}
		</fieldset>
	);
}
