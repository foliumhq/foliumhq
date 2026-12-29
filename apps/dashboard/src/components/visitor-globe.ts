import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html, HtmlMount } from "effect/ui/html";
import { Globe, Lock, Play } from "lucide";

const VisitorGlobeMessage = UiSchema.TaggedEnum({
	ChangedVisibility: { isVisible: Schema.Boolean },
	ClickedTrace: {},
});

export const VisitorGlobe = Html.component({
	name: "VisitorGlobe",
	model: Schema.Struct({ isReady: Schema.Boolean, visits: Schema.Finite }),
	message: VisitorGlobeMessage,
}).make({
	init: () => ({ isReady: false, visits: 0 }),
	update: {
		ChangedVisibility: ($, { isVisible }) =>
			$.evolve({
				isReady: true,
				visits: isVisible && $.model.visits === 0 ? 1 : $.model.visits,
			}),
		ClickedTrace: ($) => $.evolve({ visits: (visits) => visits + 1 }),
	},
	view: (h, { isReady, visits }) => {
		const visit = `visit-${visits}`;

		return h.figure
			.class("wrap globe", visits > 0 && "tracing")
			.onMount(
				HtmlMount.OnScreen({ threshold: 0.55 }).pipe(
					Mount.map((isVisible) =>
						VisitorGlobeMessage.ChangedVisibility({ isVisible }),
					),
				),
			)
			.children(
				h.img.attrs({
					src: "/assets/network.svg",
					loading: "lazy",
					width: "1280",
					height: "620",
					alt: "",
				}),
				h.svg
					.key(`routes-${visit}`)
					.class("routes")
					.attrs({ viewBox: "0 0 1280 420", "aria-hidden": "true" })
					.children(
						h.path.attr("d", "M338 248 Q630 8 926 139"),
						h.path.attrs({
							d: "M926 139 Q630 55 338 248",
							"stroke-dasharray": "3 6",
						}),
						h.path
							.class("request")
							.attrs({ d: "M338 248 Q630 8 926 139", pathLength: "1" }),
						h.path
							.class("response")
							.attrs({ d: "M926 139 Q630 55 338 248", pathLength: "1" }),
					),
				h.figcaption(
					h.div.class("visitor").children(
						h.i.key(visit).class("beacon"),
						"Visitor",
						isReady &&
							Button(h, {
								variant: "outline",
								size: "none",
								class:
									"mx-auto mt-2.5 flex gap-2 rounded-md bg-card px-3 py-[7px] text-[13px] font-[450] hover:bg-secondary motion-reduce:hidden max-sm:gap-1.5 max-sm:px-2.5 max-sm:text-xs",
								onPress: VisitorGlobeMessage.ClickedTrace(),
							}).children(
								Icon(h, { icon: Play, class: "w-[11px] fill-current" }),
								"Trace a visit",
							),
					),
					h.div.class("origin").children(
						h.i.class("beacon"),
						"Your server",
						h.div
							.key(`local-${visit}`)
							.class("local")
							.children(
								h.span
									.class("store")
									.children(Icon(h, { icon: Globe }), "Store"),
								h.span.class("query").attr("aria-hidden", "true"),
								h.span
									.class("private")
									.children(Icon(h, { icon: Lock }), "Postgres"),
							),
					),
				),
			);
	},
});
