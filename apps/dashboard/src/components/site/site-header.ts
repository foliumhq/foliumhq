import { Icon } from "@foliumhq/ui/components/icon";
import { Html } from "effect/ui/html";
import { ArrowUpRight } from "lucide";
import { Brand } from "./brand";

export const HeaderLaunchRef = Html.ref("HeaderLaunch", "a");

export type SiteHeaderProps<M> = {
	isInert?: boolean;
	onLaunch?: M;
};

export function SiteHeader<M>(
	h: Html.H<M>,
	{ isInert = false, onLaunch }: SiteHeaderProps<M>,
) {
	const launch = h.a
		.class("launch")
		.attr("href", "/#demo")
		.ref(HeaderLaunchRef)
		.children("Try the demo", Icon(h, { icon: ArrowUpRight }));

	return h.header.attr("inert", isInert ? "" : undefined).children(
		h.nav
			.class("wrap")
			.attr("aria-label", "Main")
			.children(
				Brand(h),
				h.a.class("max-sm:hidden").attr("href", "/#how").children("Product"),
				h.a.class("max-sm:hidden").attr("href", "/pricing").children("Pricing"),
				h.a
					.class("max-sm:hidden")
					.attr("href", "https://docs.foliumhq.com")
					.children("Docs"),
				h.a.class("max-sm:hidden").attr("href", "/#questions").children("FAQ"),
				h.a.attr("href", "https://app.foliumhq.com").children("Sign in"),
				onLaunch === undefined
					? launch
					: launch.on("click", onLaunch, { preventDefault: true }),
			),
	);
}
