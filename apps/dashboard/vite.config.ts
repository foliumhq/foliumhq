import tailwindcss from "@tailwindcss/vite";
import { plugin as effectUi } from "effect/ui/html/HtmlServerVite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [
		tailwindcss(),
		effectUi({ entry: "/src/entry.server.ts", serverOutDir: "dist-server" }),
	],
	ssr: {
		noExternal: true,
		optimizeDeps: { include: ["lowlight", "highlight.js/lib/languages/*"] },
	},
	server: {
		port: Number(process.env.PORT ?? 3002),
		strictPort: true,
		allowedHosts: [".ts.net"],
		proxy: Object.fromEntries(
			["/api", "/rpc", "/install"].map((path) => [
				path,
				{ target: process.env.API_URL ?? "http://localhost:3000", ws: true },
			]),
		),
	},
});
