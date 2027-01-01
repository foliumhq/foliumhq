import { Head } from "effect/ui";
import { HtmlHead } from "effect/ui/html";

const SITE_URL = "https://foliumhq.com";

export type PageHeadProps = {
	title: string;
	description: string;
	path: string;
};

export function pageHead({ title, description, path }: PageHeadProps) {
	const url = `${SITE_URL}${path}`;
	const siteId = `${SITE_URL}/#site`;
	const organizationId = `${SITE_URL}/#organization`;
	const softwareId = `${SITE_URL}/#software`;

	return [
		Head.title(title),
		HtmlHead.meta({ name: "description", content: description }),
		HtmlHead.link({ rel: "canonical", href: url }),
		HtmlHead.meta({ property: "og:site_name", content: "Folium" }),
		HtmlHead.meta({ property: "og:type", content: "website" }),
		HtmlHead.meta({ property: "og:title", content: title }),
		HtmlHead.meta({ property: "og:description", content: description }),
		HtmlHead.meta({ property: "og:url", content: url }),
		HtmlHead.meta({
			property: "og:image",
			content: `${SITE_URL}/assets/folium-coast.jpg`,
		}),
		HtmlHead.meta({
			property: "og:image:alt",
			content: "Folium — Deploy apps to your own servers",
		}),
		HtmlHead.meta({ property: "og:image:width", content: "1200" }),
		HtmlHead.meta({ property: "og:image:height", content: "630" }),
		HtmlHead.meta({ name: "twitter:card", content: "summary_large_image" }),
		HtmlHead.jsonLd({
			"@context": "https://schema.org",
			"@graph": [
				{
					"@type": "WebSite",
					"@id": siteId,
					name: "Folium",
					alternateName: "foliumhq.com",
					url: `${SITE_URL}/`,
					publisher: { "@id": organizationId },
				},
				{
					"@type": "Organization",
					"@id": organizationId,
					name: "Folium",
					url: `${SITE_URL}/`,
					logo: `${SITE_URL}/assets/folium-logo.png`,
					sameAs: [
						"https://github.com/foliumhq",
						"https://www.npmjs.com/package/@foliumhq/cli",
					],
				},
				{
					"@type": "WebPage",
					name: title,
					description,
					url,
					isPartOf: { "@id": siteId },
					about: { "@id": softwareId },
				},
				{
					"@type": "SoftwareApplication",
					"@id": softwareId,
					name: "Folium",
					url: `${SITE_URL}/`,
					applicationCategory: "DeveloperApplication",
					operatingSystem: "Web",
					description:
						"A deployment platform for running applications and databases on your own servers.",
				},
			],
		}),
	];
}
