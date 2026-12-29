import { CurrentUser } from "@foliumhq/api/auth";
import { parseRepo } from "@foliumhq/api/parse-repo";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { Effect } from "effect";
import { imports } from "../db/deploy-tables";
import { checkCanBuild } from "../repos/check-can-build";
import { readRepo } from "../repos/read-repo";
import { clearFailedImports } from "./clear-failed-imports";

export const deployRepo = Effect.fn("deployRepo")(function* (
	projectId: string,
	input: string,
) {
	const db = yield* Writer;
	yield* checkCanBuild();
	const parsed = parseRepo(input);
	if (parsed === undefined) {
		return yield* new Unavailable({
			message: "Type a repo as owner/name, or paste its GitHub address",
		});
	}
	const { repo, tree } = parsed;
	const { id: userId } = yield* CurrentUser;
	yield* clearFailedImports(projectId);
	const [started] = yield* db
		.insert(imports)
		.values({ projectId, repo })
		.returning({ importId: imports.id });
	if (started === undefined) return yield* Effect.die("No import was saved");
	const { importId } = started;
	yield* readRepo.schedule({ importId, projectId, repo, tree, userId });
	return { importId };
});
