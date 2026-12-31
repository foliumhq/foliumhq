import type { DatabaseEngine } from "@foliumhq/api/project";
import type { Repo } from "@foliumhq/api/repo";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { DateTime } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Input } from "effect/ui/kit";
import {
	ChevronRight,
	Database,
	FolderGit2,
	Layers,
	Lock,
	Plus,
	Search,
} from "lucide";

const databases = [
	{ engine: "postgres", label: "Postgres", icon: Database },
	{ engine: "redis", label: "Redis", icon: Layers },
] as const;

export type RepoPaletteProps<M, Children, Footer> = {
	search: string;
	repos: ReadonlyArray<Repo> | null;
	connectUrl: string | null;
	reposError: string | null;
	reading: string | null;
	onUpdateSearch: (search: string) => M;
	onSubmitSearch: M;
	onPressRepo: (repo: string) => M;
	onPressDatabase: (engine: DatabaseEngine) => M;
	children: Children;
	footer: Footer;
};

export function RepoPalette<
	M,
	Children extends View.Children<M>,
	Footer extends View.Children<M>,
>(
	h: Html.H<M>,
	{
		search,
		repos,
		connectUrl,
		reposError,
		reading,
		onUpdateSearch,
		onSubmitSearch,
		onPressRepo,
		onPressDatabase,
		children,
		footer,
	}: RepoPaletteProps<M, Children, Footer>,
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
				...children,
				h.div
					.class("palette-rows")
					.attr("aria-busy", `${repos === null && reposError === null}`)
					.children(
						repos === null &&
							reposError === null &&
							["58%", "44%", "52%", "38%"].map((width) =>
								h.div
									.key(width)
									.class("palette-row loading")
									.style({ "--width": width }),
							),
						repos?.map(({ fullName, language, pushedAt, isPrivate }) =>
							h.button
								.key(fullName)
								.class("palette-row")
								.attr("type", "button")
								.on("click", onPressRepo(fullName))
								.children(
									Icon(h, { icon: isPrivate ? Lock : FolderGit2 }),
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
						connectUrl !== null &&
							h.a
								.key("connect")
								.class("palette-row")
								.attrs({ href: connectUrl, rel: "external" })
								.children(Icon(h, { icon: Plus }), "Add repos from GitHub"),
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
				...footer,
			),
		);
}
