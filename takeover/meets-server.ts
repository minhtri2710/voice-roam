// Tells each page that has Bots' table whether Voice has taken over (./meets.ts).
import { allow, deny, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import { peopleOnly } from "../src/people.ts";
import { TakeoverStore } from "./here.ts";
import { HasTable, Meets } from "./meets.ts";

export function serveMeets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(HasTable, () => ({}), peopleOnly);
	host.serve(
		Meets,
		(_params, _principal, _admitted, self) => {
			const rows = self.liveQuery(self.get(TakeoverStore, {}).taken.now, {}, { first: 1 });
			return {
				taken: self.derive(
					[rows],
					([
						{
							rows: [taken],
						},
					]) => taken ?? false,
				),
			};
		},
		{
			admit: ({ page }, principal, self) => {
				const isPerson = callerOfPrincipal(principal)?.kind === "person";
				return self.derive([host.references(HasTable)], ([pages]) =>
					isPerson && pages.some(({ params }) => params.page === page)
						? allow({})
						: deny("voice: this page doesn't have Bots' table"),
				);
			},
		},
	);
}
