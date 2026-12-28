import { expect, test } from "bun:test";
import {
	environmentPath,
	workspacePath,
	Managed,
} from "@foliumhq/protocol/deployment";
import { Schema } from "effect";
import { testServer } from "./test-server";

const database = process.env.FOLIUM_TEST_DATABASE_URL;
test.skipIf(!database)(
	"sessions cannot stage services or link servers outside their own workspace",
	async () => {
		if (!database) throw new Error("Missing test database");
		const { post, register, dispose } = testServer(database);
		try {
			expect((await post("/api/auth/sign-up/email", {})).status).toBe(403);
			const { cookie } = await register();
			const other = await register();
			const server = await post(
				workspacePath,
				{ _tag: "ConnectServer", name: "Host" },
				{ cookie },
			);
			const { id: serverId } = Schema.decodeUnknownSync(Managed)(
				await server.json(),
			);
			const create = { _tag: "CreateProject", name: "Store" };
			const otherProject = Schema.decodeUnknownSync(Managed)(
				await (
					await post(workspacePath, create, { cookie: other.cookie })
				).json(),
			);
			expect(
				(
					await post(
						workspacePath,
						{ _tag: "RotateToken", serverId },
						{ cookie: other.cookie },
					)
				).status,
			).toBe(409);
			const project = await post(workspacePath, create, { cookie });
			const { id: projectId } = Schema.decodeUnknownSync(Managed)(
				await project.json(),
			);
			const add = {
				projectId,
				change: {
					_tag: "Add",
					name: "web",
					application: { image: "nginx:alpine", port: 80, serverId },
				},
			};
			expect(
				(
					await post(
						environmentPath,
						{ ...add, projectId: otherProject.id },
						{ cookie: other.cookie },
					)
				).status,
			).toBe(409);
			expect(
				(await post(environmentPath, add, { cookie: other.cookie })).status,
			).toBe(409);
			expect(
				(
					await post(
						workspacePath,
						{ _tag: "RenameProject", projectId, name: "Taken" },
						{ cookie: other.cookie },
					)
				).status,
			).toBe(409);
			expect((await post(environmentPath, add)).status).toBe(401);
			expect(
				(
					await post(environmentPath, add, {
						cookie,
						origin: "https://other.example.org",
					})
				).status,
			).toBe(401);
			expect((await post(environmentPath, add, { cookie })).status).toBe(204);
			expect((await post("/api/auth/sign-out", {}, { cookie })).status).toBe(
				200,
			);
			expect((await post(environmentPath, add, { cookie })).status).toBe(401);
		} finally {
			await dispose();
		}
	},
);
