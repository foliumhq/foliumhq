import { databaseHostNames, type Hosting } from "@foliumhq/api/hosting";
import type { Html } from "effect/ui/html";
import { formatDay } from "#components/format-day";

export type DatabasePlaceProps = { hosting: Hosting };

export function DatabasePlace<M>(
	h: Html.H<M>,
	{ hosting: { host, status, database, oldCopyUntil } }: DatabasePlaceProps,
) {
	return h.dl
		.class("database-place")
		.children(
			h.dt("Runs on"),
			h.dd(`${databaseHostNames[host]}, as ${database}`),
			status === "leaving" && h.dt.key("waiting").children("Waiting for"),
			status === "leaving" &&
				h.dd
					.key("waiting-for")
					.children(
						"An app still uses the old address. Put the DATABASE_URL reference in its variables.",
					),
			oldCopyUntil !== null && h.dt.key("old").children("Old copy"),
			oldCopyUntil !== null &&
				h.dd
					.key("old-until")
					.children(`On your server until ${formatDay(oldCopyUntil)}`),
		);
}
