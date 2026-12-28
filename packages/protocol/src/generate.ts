import { Schema } from "effect";
import { daemonPath, Deployment, Report } from "./deployment";

const directory = new URL("../../../apps/daemon/schema/", import.meta.url);

for (const [title, contract] of Object.entries({ Deployment, Report })) {
	const { schema, definitions } = Schema.toJsonSchemaDocument(contract);
	const document = { title, ...schema, definitions };
	await Bun.write(
		new URL(`${title}.json`, directory),
		`${JSON.stringify(document, null, "\t")}\n`,
	);
}
await Bun.write(new URL("daemon-path", directory), daemonPath);
