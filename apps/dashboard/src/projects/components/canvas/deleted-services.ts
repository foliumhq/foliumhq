import type { DeletedService } from "@foliumhq/api/project";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import type { Html } from "effect/ui/html";
import { Trash2 } from "lucide";
import { formatDay } from "#components/format-day";
import { serviceIcons } from "./service-icons";

export type DeletedServicesProps<M> = {
	services: ReadonlyArray<DeletedService>;
	onPressRestore: (serviceId: string) => M;
	onPressPurge: (service: DeletedService) => M;
};

export function DeletedServices<M>(
	h: Html.H<M>,
	{ services, onPressRestore, onPressPurge }: DeletedServicesProps<M>,
) {
	return h.ul.class("palette-rows").children(
		services.map((service) =>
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
	);
}
