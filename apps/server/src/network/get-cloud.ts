import type { Cloud, Server } from "@foliumhq/api/server";

const clouds: ReadonlyMap<string | null, Cloud> = new Map([
	["Google", "google"],
	["Azure", "azure"],
]);

type Host = {
	readonly provider: Server["provider"];
	readonly vendor: string | null;
};

export const getCloud = ({ provider, vendor }: Host) =>
	provider === "aws" ? "aws" : (clouds.get(vendor) ?? "other");
