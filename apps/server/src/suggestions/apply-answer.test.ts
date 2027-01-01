import { expect, test } from "bun:test";
import { applyAnswer } from "./apply-answer";
import { getExcerpt } from "./get-excerpt";
import { scanText } from "./scan-text";

test("a name the model made up is never suggested", () => {
	const scan = scanText(
		"config.go",
		'const clientId = "APP_OIDC_CLIENTID"\nos.Getenv("APP_SECRET")',
		"",
	);
	const { found, required } = applyAnswer([scan], scan.reads, {
		question: "",
		required: [
			{ name: "APP_SECRET", secretLength: 4 },
			{ name: "APP_OIDC_CLIENT_ID", secretLength: null },
		],
		others: ["APP_OIDC_CLIENTID", "APP_MADE_UP"],
	});
	expect(required).toEqual([
		{ name: "APP_SECRET", path: "config.go", line: 2, secretLength: 16 },
	]);
	expect(found.map(({ name }) => name)).toEqual(["APP_OIDC_CLIENTID"]);
});

test("secrets committed to a repo aren't sent to the model", () => {
	const read = (path: string, text: string) =>
		getExcerpt(path, text, scanText(path, text, ""), "")?.text;

	const names = ["A_A", "B_B", "C_C", "D_D", "E_E", "F_F", "G_G"];
	const env = [
		...names.map((name) => `${name}=hunter2`),
		'SIGNING_KEY="-----BEGIN KEY-----\nhunter2\n-----END KEY-----"',
	].join("\n");
	for (const path of [".env", "prod.env", ".env.production.local"]) {
		expect(read(path, env)).toBe(
			[...names, "SIGNING_KEY"].map((name) => `${name}=`).join("\n"),
		);
	}
	expect(read(".env.example", "API_KEY=abc123def456abc123def456abc1")).toBe(
		"API_KEY=[hidden]",
	);
	expect(
		read(".env.example", "DATABASE_URL=postgres://ana:hunter2@db.acme.io/app"),
	).toBe("DATABASE_URL=postgres://[hidden]@db.acme.io/app");
});
