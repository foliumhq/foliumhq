import type { ServiceSettings } from "@foliumhq/api/project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { services } from "../db/project-tables";
import { startDeployment } from "../deployments/start-deployment";

const toSetting = (text: string | null) => text?.trim() || null;

export const saveSettings = Effect.fn("saveSettings")(function* (
	service: typeof services.$inferSelect,
	settings: ServiceSettings,
) {
	const db = yield* Writer;
	if (service.kind === "database") {
		return yield* new Unavailable({
			message: "Folium starts and checks databases by itself",
		});
	}
	const startCommand = toSetting(settings.startCommand);
	const healthPath = toSetting(settings.healthPath);
	if (
		healthPath !== null &&
		!/^\/[\w\-.~!$&'()*+,;=:@%/?]*$/.test(healthPath)
	) {
		return yield* new Unavailable({
			message: "Write the health check as a path, like /health",
		});
	}
	const isUnchanged =
		startCommand === service.startCommand && healthPath === service.healthPath;
	if (isUnchanged) return { hasChanged: false };

	yield* db
		.update(services)
		.set({ startCommand, healthPath })
		.where(eq(services.id, service.id));
	yield* startDeployment(service.id);
	return { hasChanged: true };
});
