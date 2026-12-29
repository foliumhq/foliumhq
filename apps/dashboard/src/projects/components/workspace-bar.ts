import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { AppRoute } from "#routes";

export type WorkspaceBarProps<Title, Actions> = {
	organization: { id: string; name: string } | null;
	isLinked: boolean;
	title: Title;
	actions: Actions;
};

export function WorkspaceBar<
	M,
	Title extends View.Children<M>,
	Actions extends View.Children<M>,
>(
	h: Html.H<M>,
	{ organization, isLinked, title, actions }: WorkspaceBarProps<Title, Actions>,
) {
	const brand = [
		h.img.attrs({
			src: "/assets/folium.svg",
			alt: "",
			width: "21",
			height: "21",
		}),
		organization !== null && h.span(organization.name),
	];

	return h.div.class("workspace-bar").children(
		h.div.class("project-name").children(
			organization !== null && isLinked
				? h.a
						.class("organization")
						.attrs({
							href: AppRoute.Organization.href({
								params: { id: organization.id },
							}),
							"aria-label": `All projects in ${organization.name}`,
						})
						.children(brand)
				: h.span.class("organization").children(brand),
			title,
		),
		h.div.class("bar-actions").children(actions),
	);
}
