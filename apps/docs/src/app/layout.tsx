import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { Metadata } from "next";
import { Provider } from "@/components/provider";
import { SITE_URL } from "@/lib/site-url";
import { source } from "@/lib/source";
import "./global.css";

export const metadata: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: { default: "Folium docs", template: "%s | Folium docs" },
	icons: [{ url: "/favicon.ico", sizes: "96x96" }, "/favicon.svg"],
	openGraph: {
		siteName: "Folium docs",
		images: "https://foliumhq.com/assets/folium-coast.jpg",
	},
};

export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<html lang="en" className="dark">
			<body className="flex min-h-screen flex-col">
				<Provider>
					<DocsLayout
						tree={source.getPageTree()}
						githubUrl="https://github.com/foliumhq/foliumhq"
						themeSwitch={{ enabled: false }}
						links={[
							{
								text: "Open app",
								url: "https://app.foliumhq.com",
								external: true,
							},
							{
								text: "foliumhq.com",
								url: "https://foliumhq.com",
								external: true,
							},
						]}
						nav={{
							title: (
								<>
									<img src="/folium.svg" alt="" width={22} height={22} />
									Folium
								</>
							),
						}}
					>
						{children}
					</DocsLayout>
				</Provider>
			</body>
		</html>
	);
}
