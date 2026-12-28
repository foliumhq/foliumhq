import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
	appType: "mpa",
	plugins: [tailwindcss()],
	server: {
		port: Number(process.env.PORT ?? 3002),
		strictPort: true,
		proxy: {
			"/api": {
				target: process.env.FOLIUM_API ?? "http://127.0.0.1:3000",
				ws: true,
			},
		},
		allowedHosts: [".ts.net"],
	},
});
