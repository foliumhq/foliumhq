import type { Html } from "effect/ui/html";
import { Brand } from "./brand";

export type SiteFooterProps = {
	isInert?: boolean;
};

export function SiteFooter<M>(
	h: Html.H<M>,
	{ isInert = false }: SiteFooterProps,
) {
	return h.footer
		.class("wrap")
		.attr("inert", isInert ? "" : undefined)
		.children(
			Brand(h),
			h.a.attr("href", "/#how").children("How it works"),
			h.a.attr("href", "/pricing").children("Pricing"),
			h.a.attr("href", "https://docs.foliumhq.com").children("Docs"),
			h.a.attr("href", "/#questions").children("FAQ"),
			h.a
				.attr("href", "https://github.com/foliumhq/foliumhq")
				.children("GitHub"),
			h.a.attr("href", "/#demo").children("Demo"),
			h.small("Folium is a product of Sole Fox, LLC"),
		);
}
