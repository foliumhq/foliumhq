import { web } from "@e2e-dev/web";
import type { E2EConfig } from "e2e";

const app = {
	url: "http://127.0.0.1:0",
	permissions: { "clipboard-write": "grant" as const },
	command: {
		executable: "bun",
		args: ["run", "wrangler", "dev", "--ip", "127.0.0.1", "--port", "{port}"],
		log: ".e2e/logs/app.log",
	},
};

export default {
	targets: [
		{ name: "desktop", engine: web(), app },
		{
			name: "narrow",
			engine: web({ viewport: { width: 390, height: 844 } }),
			app,
		},
	],
	video: "on",
} satisfies E2EConfig;
