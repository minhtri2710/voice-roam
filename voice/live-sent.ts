// How a message that Talk live sent by itself is known: by the id its page sends it with, which Pi keeps with the message.
import { arr, int, method, obj, PersonId, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { voicePlugin } from "../plugin.ts";

/** How such an id begins: `HEARD` where the answer is read aloud too. */
export const LIVE = `${voicePlugin.id("live")}:`;
export const HEARD = `${voicePlugin.id("live-heard")}:`;
export const Request = str({ min: 1, max: 100 });
export const Entries = arr(int({ min: 0 }), { max: 200 });

/** The id as Pi keeps it (its sessions plugin's `submit`): a person's own ids only. */
export const kept = (person: string, request: string) => `sessions:${person}:${request}`;
/** The id the plugin Inbox sends the answer to a decision card with, in the name of who answered. */
export const cardAnswer = (request: string) => `beowulf.inbox:${request}`;
export const isHeard = (id: string | undefined) => id?.startsWith("sessions:") === true && id.includes(`:${HEARD}`);

/** On the session's worker, for the server alone: which entries a person's messages with these ids became, if they did. */
export const LiveSent = voicePlugin.remote("live-sent", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		entries: method(
			obj({ conversation: ConversationKey, person: PersonId, requests: arr(Request, { max: 200 }) }),
			arr(obj({ request: Request, entry: int() })),
		),
		/** Which of these entries are the person's answers to decision cards, with the ids the Inbox sent them with. */
		cards: method(
			obj({ conversation: ConversationKey, person: PersonId, entries: Entries }),
			arr(obj({ request: str(), entry: int() })),
		),
	},
});
