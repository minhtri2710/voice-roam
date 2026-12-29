// Asking the agent for short answers while a person talks live and hears them.
import { obj, Session, SessionId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { voicePlugin } from "../plugin.ts";

/** Held by the page of who talks live, for as long as they do: the hold is the switch. It counts only with the right to send. */
export const ShortAnswers = voicePlugin.remote(
	"short-answers",
	{
		version: 1,
		params: { session: SessionId, conversation: ConversationKey },
		hostAddress: ({ session }) => Session({ session }),
		admission: obj({}),
		state: {},
		methods: {},
		ticks: { send: { gives: [] } },
	},
	{ linger: false },
);
