import tailwindcss from "@tailwindcss/vite";
import { plugin as effectUi } from "effect/ui/html/HtmlServerVite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [tailwindcss(), effectUi({ entry: "/src/entry.server.ts" })],
	server: {
		port: 3002,
		allowedHosts: [".ts.net"],
	},
});
