import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { MAX_FILE_BYTES, VolumesRpc } from "@foliumhq/api/volume";
import type { Handler } from "@foliumhq/live/action";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import type { FileRequest } from "../daemon/protocol";
import { servers, volumeRemovals } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { redeployCurrent } from "../deployments/redeploy-current";
import { findService } from "../projects/find-owned";
import { setVolume } from "./set-volume";
import { VolumeFiles } from "./volume-files";

const checkOnlyFile = Effect.fn("checkOnlyFile")(function* (
	serviceId: string,
	path: string,
) {
	const { name, volumePath, isVolumeFile } = yield* findService(serviceId);
	const only = volumePath?.split("/").at(-1);
	if (!isVolumeFile || path === only) return;
	return yield* new Unavailable({
		message: `${name} only keeps ${only}. Save it with that name`,
	});
});

const findOnline = Effect.fn("findOnline")(function* (serviceId: string) {
	const db = yield* Reader;
	const { serverIds } = yield* findService(serviceId);
	return yield* db
		.select()
		.from(servers)
		.where(and(inArray(servers.id, serverIds), eq(servers.status, "online")));
});

const findHome = Effect.fn("findHome")(function* (serviceId: string) {
	const db = yield* Reader;
	const { name, kind, volumePath, serverIds } = yield* findService(serviceId);
	if (kind === "database") {
		return yield* new Unavailable({
			message: "Changing a database’s files would break it",
		});
	}
	if (volumePath === null) {
		return yield* new Unavailable({ message: `${name} has no volume yet` });
	}
	const [server] = yield* db
		.select()
		.from(servers)
		.where(inArray(servers.id, serverIds));
	if (server === undefined) {
		return yield* new Unavailable({
			message: `${name} isn’t on a server yet`,
		});
	}
	if (server.status !== "online") {
		return yield* new Unavailable({ message: `${server.name} is offline` });
	}
	return server;
});

const deleteVolume = Effect.fn("deleteVolume")(function* (serviceId: string) {
	const db = yield* Writer;
	const { isAgent } = yield* CurrentUser;
	const { kind, volumePath, serverIds } = yield* findService(serviceId);
	if (isAgent) {
		return yield* new Unavailable({
			message: "Only a person can delete a volume, on the canvas",
		});
	}
	if (kind === "database") {
		return yield* new Unavailable({
			message: "Delete the database to delete its data",
		});
	}
	if (volumePath === null) return;
	yield* db
		.update(services)
		.set({ volumePath: null, isVolumeFile: false })
		.where(eq(services.id, serviceId));
	for (const serverId of serverIds) {
		yield* db
			.insert(volumeRemovals)
			.values({ serviceId, serverId })
			.onConflictDoNothing();
	}
	yield* redeployCurrent(serviceId, true);
});

export const VolumesLive = VolumesRpc.toLayer(
	Effect.gen(function* () {
		const live = yield* Live;
		const volumeFiles = yield* VolumeFiles;
		const actions = yield* Effect.context<Handler<"BuildImage">>();

		const request = Effect.fnUntraced(function* (
			serviceId: string,
			action: FileRequest["action"],
		) {
			const server = yield* live.read(findHome(serviceId));
			return yield* volumeFiles.request(server, serviceId, action);
		});

		return {
			SetVolume: Effect.fnUntraced(function* ({ serviceId, volume }) {
				const online = yield* live.read(findOnline(serviceId));
				if (volume.isFile) {
					yield* Effect.forEach(online, volumeFiles.findConnection);
				}
				return yield* live
					.mutation(
						Effect.flatMap(findService(serviceId), (service) =>
							setVolume(service, volume),
						),
					)
					.pipe(Effect.provideContext(actions));
			}),
			DeleteVolume: ({ serviceId }) =>
				live
					.mutation(deleteVolume(serviceId))
					.pipe(Effect.provideContext(actions)),
			Files: Effect.fnUntraced(function* ({ serviceId, folders }) {
				const result = yield* request(serviceId, { _tag: "List", folders });
				return result._tag === "Listed" ? result.files : [];
			}),
			ReadFile: Effect.fnUntraced(function* ({ serviceId, path }) {
				const result = yield* request(serviceId, { _tag: "Read", path });
				if (result._tag === "Missing") {
					return yield* new NotFound({ entity: "file", id: path });
				}
				if (result._tag !== "Content") {
					return yield* Effect.die("The daemon sent no content");
				}
				return result.content;
			}),
			SaveFile: Effect.fnUntraced(function* ({
				serviceId,
				path,
				content,
				isRedeploying,
				isNew = false,
			}) {
				yield* live.read(checkOnlyFile(serviceId, path));
				if (content.length > MAX_FILE_BYTES) {
					return yield* new Unavailable({
						message: "Files can be up to 10 MB here",
					});
				}
				yield* request(serviceId, {
					_tag: "Write",
					path,
					content,
					isNew,
				});
				if (!isRedeploying) return;
				yield* live
					.mutation(redeployCurrent(serviceId, true))
					.pipe(Effect.provideContext(actions));
			}),
			DeleteFile: ({ serviceId, path }) =>
				request(serviceId, { _tag: "Delete", path }).pipe(Effect.asVoid),
		};
	}),
);
