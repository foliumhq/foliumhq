import type { WorkspaceSnapshot } from "@foliumhq/protocol/deployment";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import type { Html } from "effect/ui/html";
import { ChevronRight, Folder, Plus, Server } from "lucide";
import { DashboardRoute } from "./routes";

export type ProjectListProps<M> = {
	projects: WorkspaceSnapshot["projects"];
	servers: WorkspaceSnapshot["servers"];
	disabled: boolean;
	onCreate: M;
	onConnect: M;
	onRotate: (server: WorkspaceSnapshot["servers"][number]) => M;
};
export function ProjectList<M>(
	h: Html.H<M>,
	{
		projects,
		servers,
		disabled,
		onCreate,
		onConnect,
		onRotate,
	}: ProjectListProps<M>,
) {
	return h.main.class("overflow-auto px-5").children(
		h.div.class("mx-auto grid max-w-3xl gap-10 py-10").children(
			h.section(
				h.div.class("mb-3 flex items-center justify-between").children(
					h.h1.class("text-xl font-medium tracking-tight").children("Projects"),
					Button(h, {
						size: "sm",
						disabled,
						onPress: onCreate,
					}).children(Icon(h, { icon: Plus, class: "size-4" }), "New project"),
				),
				h.div.class("divide-y rounded-lg border bg-panel").children(
					!projects.length &&
						h.p.class("p-4 text-muted-foreground").children("No projects yet"),
					projects.map((p) =>
						h.a
							.key(p.id)
							.class("flex items-center gap-3 px-4 py-4 hover:bg-foreground/5")
							.attr(
								"href",
								DashboardRoute.Project.href({ params: { id: p.id } }),
							)
							.children(
								Icon(h, {
									icon: Folder,
									class: "size-4 shrink-0 text-muted-foreground",
								}),
								h.span.class("truncate font-medium").children(p.name),
								h.span
									.class(
										"ml-auto hidden truncate text-muted-foreground sm:block",
									)
									.children(
										`${p.serverCount} ${p.serverCount === 1 ? "server" : "servers"}`,
									),
								h.span
									.class(
										"ml-auto shrink-0 text-right text-secondary-foreground sm:ml-0 sm:w-24",
									)
									.children(
										`${p.serviceCount} ${p.serviceCount === 1 ? "service" : "services"}`,
									),
								Icon(h, {
									icon: ChevronRight,
									class: "size-4 shrink-0 text-muted-foreground",
								}),
							),
					),
				),
			),
			h.section(
				h.div.class("mb-3 flex items-center justify-between").children(
					h.h2.class("text-xl font-medium tracking-tight").children("Servers"),
					Button(h, {
						variant: "outline",
						size: "sm",
						disabled,
						onPress: onConnect,
					}).children(
						Icon(h, { icon: Plus, class: "size-4" }),
						"Connect server",
					),
				),
				h.div.class("divide-y rounded-lg border bg-panel").children(
					!servers.length &&
						h.p.class("p-4 text-muted-foreground").children("No servers yet"),
					servers.map((s) =>
						h.div
							.key(s.id)
							.class("flex items-center gap-3 px-4 py-2.5")
							.children(
								Icon(h, {
									icon: Server,
									class: "size-4 shrink-0 text-muted-foreground",
								}),
								h.span.class("truncate font-medium").children(s.name),
								Button(h, {
									variant: "ghost",
									class: "ml-auto",
									size: "sm",
									disabled,
									onPress: onRotate(s),
								}).children("Rotate token"),
							),
					),
				),
			),
		),
	);
}
