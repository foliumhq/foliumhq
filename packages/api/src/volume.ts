import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_LISTED_FILES = 1_000;

export const Volume = Schema.Struct({
	path: Schema.String,
	isFile: Schema.Boolean,
});
export type Volume = typeof Volume.Type;

export const VolumeFile = Schema.Struct({
	path: Schema.String,
	isFolder: Schema.Boolean,
	size: Schema.Int,
});
export type VolumeFile = typeof VolumeFile.Type;

const error = Schema.Union([NotFound, Unavailable]);

export class VolumesRpc extends RpcGroup.make(
	Rpc.make("SetVolume", {
		payload: { serviceId: Schema.String, volume: Volume },
		success: Schema.Struct({ hasChanged: Schema.Boolean }),
		error,
	}),
	Rpc.make("DeleteVolume", {
		payload: { serviceId: Schema.String },
		error,
	}),
	Rpc.make("Files", {
		payload: {
			serviceId: Schema.String,
			folders: Schema.Array(Schema.String),
		},
		success: Schema.Array(VolumeFile),
		error,
	}),
	Rpc.make("ReadFile", {
		payload: { serviceId: Schema.String, path: Schema.String },
		success: Schema.Uint8ArrayFromBase64,
		error,
	}),
	Rpc.make("SaveFile", {
		payload: {
			serviceId: Schema.String,
			path: Schema.String,
			content: Schema.Uint8ArrayFromBase64,
			isRedeploying: Schema.Boolean,
			isNew: Schema.optional(Schema.Boolean),
		},
		error,
	}),
	Rpc.make("DeleteFile", {
		payload: { serviceId: Schema.String, path: Schema.String },
		error,
	}),
).middleware(Auth) {}
