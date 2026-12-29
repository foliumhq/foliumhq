import type { DatabaseEngine, DeletedService } from "@foliumhq/api/project";
import type { Repo } from "@foliumhq/api/repo";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";
import { Input } from "effect/ui/kit";
import {
	ChevronRight,
	Database,
	FolderGit2,
	Layers,
	Search,
	Trash2,
} from "lucide";
import { formatDay } from "#components/format-day";
import { serviceIcons } from "./service-icons";

const databases = [
	{ engine: "postgres", label: "Postgres", icon: Database },
	{ engine: "redis", label: "Redis", icon: Layers },
] as const;

export type RepoPaletteProps<M> = {
	search: string;
	repos: ReadonlyArray<Repo> | null;
	reposError: string | null;
	reading: string | null;
	deleted: ReadonlyArray<DeletedService>;
	onUpdateSearch: (search: string) => M;
	onSubmitSearch: M;
	onPressRepo: (repo: string) => M;
	onPressDatabase: (engine: DatabaseEngine) => M;
	onPressRestore: (serviceId: string) => M;
	onPressPurge: (service: DeletedService) => M;
};

export function RepoPalette<M>(
	h: Html.H<M>,
	{
		search,
		repos,
		reposError,
		reading,
		deleted,
		onUpdateSearch,
		onSubmitSearch,
		onPressRepo,
		onPressDatabase,
		onPressRestore,
		onPressPurge,
	}: RepoPaletteProps<M>,
) {
	if (reading !== null) {
		return h.section
			.key("palette")
			.class("palette")
			.attr("aria-labelledby", "palette-title")
			.children(
				h.h1.id("palette-title").children("Deploy a repo"),
				h.p
					.class("palette-box palette-reading")
					.attr("role", "status")
					.children(StatusDot(h, { status: "pending" }), `Reading ${reading}`),
			);
	}

	return h.section
		.key("palette")
		.class("palette")
		.attr("aria-labelledby", "palette-title")
		.children(
			h.h1.id("palette-title").children("Deploy a repo"),
			h.div.class("palette-box").children(
				h.form
					.class("palette-search")
					.on("submit", onSubmitSearch)
					.children(
						Icon(h, { icon: Search }),
						Input(h, {
							element: h.input.attrs({
								type: "search",
								"aria-label": "Search your repos or paste a GitHub URL",
								placeholder: "Search your repos or paste a GitHub URL",
								autocomplete: "off",
							}),
							props: { value: search },
							onUpdate: ({ value }) => onUpdateSearch(value),
						}),
					),
				h.ul.class("palette-rows").children(
					deleted.map((service) =>
						h.li
							.key(service.id)
							.class("palette-row palette-deleted")
							.children(
								Icon(h, { icon: serviceIcons[service.kind] }),
								service.name,
								h.small(`Deleted, kept until ${formatDay(service.purgeAt)}`),
								Button(h, {
									variant: "outline",
									size: "sm",
									onPress: onPressRestore(service.id),
								})
									.attr("aria-label", `Restore ${service.name}`)
									.children("Restore"),
								Button(h, {
									variant: "ghost",
									size: "icon",
									onPress: onPressPurge(service),
								})
									.attr("aria-label", `Delete ${service.name} for good`)
									.children(Icon(h, { icon: Trash2 })),
							),
					),
				),
				h.div
					.class("palette-rows")
					.attr("aria-busy", `${repos === null && reposError === null}`)
					.children(
						repos?.map(({ fullName, language, pushedAt }) =>
							h.button
								.key(fullName)
								.class("palette-row")
								.attr("type", "button")
								.on("click", onPressRepo(fullName))
								.children(
									Icon(h, { icon: FolderGit2 }),
									fullName,
									h.small(language),
									h.time.children(
										DateTime.formatUtc(pushedAt, {
											month: "short",
											day: "numeric",
										}),
									),
								),
						),
						repos?.length === 0 &&
							search !== "" &&
							h.p.class("palette-empty").children("No repo matches."),
						reposError !== null &&
							h.p.class("palette-empty").children(reposError),
					),
				h.div.class("palette-rows").children(
					databases.map(({ engine, label, icon }) =>
						h.button
							.key(engine)
							.class("palette-row")
							.attr("type", "button")
							.on("click", onPressDatabase(engine))
							.children(
								Icon(h, { icon }),
								label,
								h.small("Database"),
								Icon(h, { icon: ChevronRight }),
							),
					),
				),
			),
		);
}
