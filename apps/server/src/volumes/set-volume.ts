import type { Volume } from "@foliumhq/api/volume";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, volumeRemovals } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { redeployCurrent } from "../deployments/redeploy-current";

const systemFolders = ["bin", "boot", "dev", "lib", "proc", "run", "sys"];

const checkPath = Effect.fn("checkPath")(function* (
	{ path, isFile }: Volume,
	source: (typeof services.$inferSelect)["source"],
) {
	const parts = path.split("/").slice(1);
	const isPath =
		/^(?:\/[\w\-.@+]+)+$/.test(path) &&
		!parts.some((part) => part === "." || part === "..");
	if (!isPath || path.length > 500) {
		return yield* new Unavailable({
			message: isFile
				? "Write where the app reads the file, like /app/config.yml"
				: "Write the whole path of the folder, like /data",
		});
	}
	const [first = ""] = parts;
	if (systemFolders.includes(first) || (!isFile && path === "/etc")) {
		return yield* new Unavailable({
			message: `The app’s system uses ${path}. Pick another ${isFile ? "file" : "folder"}`,
		});
	}
	if (!isFile && source._tag === "Repo" && path === "/app") {
		return yield* new Unavailable({
			message:
				"/app has your code, so new versions would never show up. Pick a folder inside it, like /app/data",
		});
	}
});

export const setVolume = Effect.fn("setVolume")(function* (
	{
		id,
		kind,
		source,
		serverIds,
		volumePath,
		isVolumeFile,
	}: typeof services.$inferSelect,
	volume: Volume,
) {
	const db = yield* Writer;
	if (kind === "database") {
		return yield* new Unavailable({
			message: "Databases already keep their data",
		});
	}
	yield* checkPath(volume, source);
	if (volume.path === volumePath && volume.isFile === isVolumeFile) {
		return { hasChanged: false };
	}
	const [live] = yield* db
		.select({ serverId: deployments.serverId })
		.from(deployments)
		.where(and(eq(deployments.serviceId, id), eq(deployments.status, "live")));
	const home = live?.serverId ?? serverIds[0];
	yield* db.delete(volumeRemovals).where(eq(volumeRemovals.serviceId, id));
	yield* db
		.update(services)
		.set({
			volumePath: volume.path,
			isVolumeFile: volume.isFile,
			serverIds: home === undefined ? [] : [home],
		})
		.where(eq(services.id, id));
	yield* redeployCurrent(id, true);
	return { hasChanged: true };
});
