import type { Server } from "@foliumhq/api/server";
import { CliFailure } from "../cli-failure";
import { findOne } from "../find-one";

export const findServer = (servers: ReadonlyArray<Server>, wanted: string) =>
	findOne(
		servers,
		wanted,
		new CliFailure({
			code: "not_found",
			message: `There is no server called ${wanted}`,
			next: ["folium servers list"],
		}),
	);
