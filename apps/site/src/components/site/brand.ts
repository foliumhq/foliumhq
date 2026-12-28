import type { Html } from "effect/ui/html";

export function Brand<M>(h: Html.H<M>) {
	return h.a
		.class("brand")
		.attr("href", "/")
		.children(
			h.img.attrs({
				src: "/assets/folium.svg",
				alt: "",
				width: "30",
				height: "30",
			}),
			"Folium",
		);
}
