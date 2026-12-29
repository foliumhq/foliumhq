import type { Service } from "@foliumhq/api/project";
import { isDeploying } from "@foliumhq/api/service-status";
import { Button } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";

export type ServiceActionsProps<M> = {
	service: Service;
	node: FlowNode;
	isAbove: boolean;
	databases: ReadonlyArray<Service>;
	onAddDomain: M;
	onOpenVariables: M;
	onConnect: (databaseId: string) => M;
	onRedeploy: M;
};

export function ServiceActions<M>(
	h: Html.H<M>,
	{
		service,
		node,
		isAbove,
		databases,
		onAddDomain,
		onOpenVariables,
		onConnect,
		onRedeploy,
	}: ServiceActionsProps<M>,
) {
	const domain = service.domains.find(({ status }) => status === "live");
	const hasOwnDomain = service.domains.some(({ isFolium }) => !isFolium);

	return h.div
		.key("service-actions")
		.class("card-menu card-actions nopan nowheel", isAbove && "above")
		.style({
			"--x": `${node.x}px`,
			"--y": `${isAbove ? node.y - 8 : node.y + node.height + 8}px`,
		})
		.children(
			domain !== undefined &&
				ButtonLink(h, {
					href: `https://${domain.name}`,
					variant: "outline",
					size: "sm",
				})
					.attrs({ target: "_blank", rel: "noreferrer" })
					.children("Open site"),
			!isDeploying(service) &&
				Button(h, {
					variant: "outline",
					size: "sm",
					onPress: onRedeploy,
				}).children("Redeploy"),
			service.kind !== "database" &&
				Button(h, {
					variant: "outline",
					size: "sm",
					onPress: onOpenVariables,
				}).children("Variables"),
			databases.map(({ id, name }) =>
				Button(h, { variant: "outline", size: "sm", onPress: onConnect(id) })
					.key(`connect-${id}`)
					.children(`Connect ${name}`),
			),
			!isDeploying(service) &&
				service.port !== null &&
				service.kind !== "database" &&
				Button(h, {
					variant: hasOwnDomain ? "outline" : "default",
					size: "sm",
					onPress: onAddDomain,
				}).children(hasOwnDomain ? "Domains" : "Add your domain"),
		);
}
