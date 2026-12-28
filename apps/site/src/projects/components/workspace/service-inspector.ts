import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Html } from "effect/ui/html";
import { ArrowRight, Server, X } from "lucide";
import type { Placement } from "#domain/projects/placement";
import type { Grouping } from "./grouping";
import { serviceIcons } from "./service-icons";

export const CloseInspectorRef = Html.ref("CloseInspector", "button");

export type ServiceInspectorProps<M> = {
	placement: Placement;
	grouping: Grouping;
	onClose: M;
	onPressServers: M;
};

export function ServiceInspector<M>(
	h: Html.H<M>,
	{
		placement: { key, service, server },
		grouping,
		onClose,
		onPressServers,
	}: ServiceInspectorProps<M>,
) {
	const isByServer = grouping === "servers";
	const servers = isByServer ? server.name : service.serverIds.join(" · ");

	return h.aside
		.id("service-inspector")
		.class("inspector")
		.attr("aria-label", "Service details")
		.children(
			h.div
				.key(key)
				.class("inspector-content")
				.children(
					h.div.class("inspector-head").children(
						Icon(h, { icon: serviceIcons[service.kind] }),
						h.h2(service.name),
						Button(h, {
							variant: "ghost",
							size: "icon",
							class: "ml-auto",
							onPress: onClose,
						})
							.ref(CloseInspectorRef)
							.attr("aria-label", "Close service details")
							.children(Icon(h, { icon: X })),
					),
					h.h3("Last deployment"),
					h.p(service.latestDeployment.message),
					h.code(service.latestDeployment.commit),
					h.h3("Running on"),
					Button(h, {
						variant: "ghost",
						size: "none",
						class: "w-full justify-start gap-2.5 py-1 text-card-foreground",
						disabled: isByServer,
						onPress: onPressServers,
					})
						.attr(
							"aria-label",
							isByServer ? undefined : `Show ${service.name} on ${servers}`,
						)
						.children(
							Icon(h, { icon: Server }),
							servers,
							!isByServer && Icon(h, { icon: ArrowRight, class: "ml-auto" }),
						),
					h.h3("Recent logs"),
					h.ol(service.logs.map((line) => h.li(line))),
				),
		);
}
