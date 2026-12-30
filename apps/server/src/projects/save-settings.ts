import type { ServiceSettings } from "@foliumhq/api/project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect, Equal } from "effect";
import { services } from "../db/project-tables";
import { redeployCurrent } from "../deployments/redeploy-current";
import { startDeployment } from "../deployments/start-deployment";

const toSetting = (text: string | null) => text?.trim() || null;

export const saveSettings = Effect.fn("saveSettings")(function* (
	service: typeof services.$inferSelect,
	settings: ServiceSettings,
	newBranch: string | undefined,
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
	const isTooLong =
		(startCommand?.length ?? 0) > 2_000 || (healthPath?.length ?? 0) > 500;
	if (isTooLong) {
		return yield* new Unavailable({
			message:
				"That’s too long. A start command fits 2,000 characters and a health check 500",
		});
	}
	const branch = toSetting(newBranch ?? null);
	const source =
		service.source._tag === "Repo" && branch !== null
			? { ...service.source, branch }
			: service.source;
	const isSameSource = Equal.equals(source, service.source);
	const isUnchanged =
		startCommand === service.startCommand &&
		healthPath === service.healthPath &&
		isSameSource;
	if (isUnchanged) return { hasChanged: false };

	yield* db
		.update(services)
		.set({ startCommand, healthPath, source })
		.where(eq(services.id, service.id));
	yield* isSameSource
		? redeployCurrent(service.id, true)
		: startDeployment(service.id);
	return { hasChanged: true };
});
