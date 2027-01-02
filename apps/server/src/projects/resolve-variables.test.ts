import { expect, test } from "bun:test";
import { DateTime, Effect } from "effect";
import { resolveVariables, type StoredService } from "./resolve-variables";

const makeService = (
	name: string,
	variables: string,
	values: Partial<StoredService> = {},
): StoredService => ({
	id: name,
	projectId: "project",
	importId: null,
	name,
	kind: "api",
	source: { _tag: "Image", image: name },
	port: 3000,
	column: 0,
	row: 0,
	isPlacementAutomatic: true,
	serverIds: [],
	environment: {},
	variables,
	volumePath: null,
	isVolumeFile: false,
	repoId: null,
	deploysOnPush: false,
	userId: null,
	startCommand: null,
	healthPath: null,
	purgeAt: null,
	plan: null,
	createdAt: DateTime.toDate(DateTime.makeUnsafe(0)),
	...values,
});

const postgres = makeService("my.db", "", {
	kind: "database",
	source: { _tag: "Database", engine: "postgres", version: "18" },
	port: 5432,
	environment: { POSTGRES_PASSWORD: "secret" },
});

test("references are filled in through other services, inside text", () => {
	const api = makeService("api", `DB=\${{ my.db.DATABASE_URL }}`);
	const web = makeService(
		"web",
		`DB=\${{api.DB}}&app=web\nAPI='\${{api.PRIVATE_URL}}/v1'\nPRICE=$5 {{x}}`,
	);
	const { variables, used } = Effect.runSync(
		resolveVariables(web, [postgres, api, web]),
	);
	expect(variables).toEqual({
		DB: "postgresql://postgres:secret@my.db:5432/postgres?sslmode=disable&app=web",
		API: "http://api:3000/v1",
		PRICE: "$5 {{x}}",
	});
	expect(used).toEqual([postgres, api]);
});

test("a reference that can't be filled in says which one and why", () => {
	const fail = (variables: string, api = "") => {
		const web = makeService("web", variables);
		const project = [postgres, makeService("api", api), web];
		return Effect.runSync(Effect.flip(resolveVariables(web, project))).message;
	};
	expect(fail(`A=\${{db.URL}}`)).toBe(
		`web.A uses \${{db.URL}}, but this project has no service called db`,
	);
	expect(fail(`A=\${{api.constructor}}`)).toBe(
		`web.A uses \${{api.constructor}}, but api has no constructor. It has PRIVATE_URL, PRIVATE_HOST, PRIVATE_PORT`,
	);
	expect(fail(`A=\${{api.B}}`, `B=\${{web.A}}`)).toBe(
		"web.A → api.B → web.A goes in a circle",
	);
	expect(fail(`A=\${{api.B}`)).toBe(
		`web.A has a reference that never closes. Write it like \${{postgres.DATABASE_URL}}`,
	);
	const doubling = Array.from(
		{ length: 40 },
		(_, index) => `V${index}=\${{api.V${index + 1}}}\${{api.V${index + 1}}}`,
	);
	expect(fail(`A=\${{api.V0}}`, [...doubling, "V40=xx"].join("\n"))).toBe(
		"The variables of web are too long once their references are filled in",
	);
});
