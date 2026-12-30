import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import type { services } from "../db/project-tables";
import { getHostedUrl } from "../hosting/is-hosted";
import { databases } from "./databases";
import { parseVariables } from "./parse-variables";

export type StoredService = typeof services.$inferSelect;

const REFERENCE = /\$\{\{([^{}]*)\}\}/;
const EVERY_REFERENCE = new RegExp(REFERENCE, "g");
const OPENING = "${{";
const MAX_LENGTH = 1_000_000;

export const toReference = (service: string, variable: string) =>
	`\${{${service}.${variable}}}`;

const splitReference = (reference: string) => {
	const text = reference.trim();
	const dot = text.lastIndexOf(".");
	return {
		service: text.slice(0, Math.max(dot, 0)),
		name: text.slice(dot + 1),
	};
};

const getHostedValues = (urlVariable: string, url: string) => {
	const { username, password, hostname, port, pathname } = new URL(url);
	return {
		[urlVariable]: url,
		USER: decodeURIComponent(username),
		PASSWORD: decodeURIComponent(password),
		DATABASE: pathname.slice(1),
		PRIVATE_HOST: hostname,
		PRIVATE_PORT: port,
	};
};

const getReadyValues = (service: StoredService) => {
	const { name, port, source, environment } = service;
	const hostedUrl = getHostedUrl(service);
	if (source._tag === "Database" && hostedUrl !== undefined) {
		return getHostedValues(databases[source.engine].urlVariable, hostedUrl);
	}
	const address = {
		PRIVATE_HOST: name,
		...(port !== null && { PRIVATE_PORT: `${port}` }),
	};
	if (source._tag !== "Database") {
		return {
			...(port !== null && { PRIVATE_URL: `http://${name}:${port}` }),
			...address,
		};
	}
	const { passwordVariable, getValues } = databases[source.engine];
	const { [passwordVariable]: password = "" } = environment;
	return { ...getValues(`${name}:${port}`, password), ...address };
};

export const getOfferedNames = (service: StoredService) =>
	Object.keys({
		...getReadyValues(service),
		...parseVariables(service.variables),
	});

export const findReferenced = (
	{ variables }: StoredService,
	project: ReadonlyArray<StoredService>,
) => {
	const names = Object.values(parseVariables(variables)).flatMap((value) =>
		value
			.split(REFERENCE)
			.filter((_, index) => index % 2 === 1)
			.map((reference) => splitReference(reference).service),
	);
	return project.filter(({ name }) => names.includes(name));
};

export const resolveVariables = Effect.fnUntraced(function* (
	service: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const known = new Map(
		project.map((owner) => [
			owner.name,
			{
				owner,
				written: new Map(Object.entries(parseVariables(owner.variables))),
				ready: new Map(Object.entries(getReadyValues(owner))),
			},
		]),
	);
	const resolved = new Map<string, string>();
	const used = new Set<StoredService>();
	let length = 0;

	const fill = Effect.fnUntraced(function* (
		text: string,
		path: ReadonlyArray<string>,
	): Effect.fn.Return<string, Unavailable> {
		const parts = yield* Effect.forEach(text.split(REFERENCE), (part, index) =>
			index % 2 === 0 ? Effect.succeed(part) : find(part, path),
		);
		if (text.replace(EVERY_REFERENCE, "").includes(OPENING)) {
			return yield* new Unavailable({
				message: `${path.at(-1)} has a reference that never closes. Write it like ${toReference("postgres", "DATABASE_URL")}`,
			});
		}
		const filled = parts.join("");
		length += filled.length;
		if (length <= MAX_LENGTH) return filled;
		return yield* new Unavailable({
			message: `The variables of ${service.name} are too long once their references are filled in`,
		});
	});

	const find = Effect.fnUntraced(function* (
		reference: string,
		path: ReadonlyArray<string>,
	): Effect.fn.Return<string, Unavailable> {
		const wanted = splitReference(reference);
		const key = `${wanted.service}.${wanted.name}`;
		const user = `${path.at(-1)} uses \${{${reference}}}`;
		if (wanted.service === "" || wanted.name === "") {
			return yield* new Unavailable({
				message: `${user}. Write it like ${toReference("postgres", "DATABASE_URL")}`,
			});
		}
		const found = known.get(wanted.service);
		if (found === undefined) {
			return yield* new Unavailable({
				message: `${user}, but this project has no service called ${wanted.service}`,
			});
		}
		if (path.includes(key)) {
			return yield* new Unavailable({
				message: `${[...path, key].join(" → ")} goes in a circle`,
			});
		}

		const { owner, written, ready } = found;
		const text = written.get(wanted.name);
		if (text === undefined) {
			const value = ready.get(wanted.name);
			if (value === undefined) {
				return yield* new Unavailable({
					message: `${user}, but ${owner.name} has no ${wanted.name}. It has ${getOfferedNames(owner).join(", ")}`,
				});
			}
			if (owner.id !== service.id) used.add(owner);
			return value;
		}
		const value = resolved.get(key) ?? (yield* fill(text, [...path, key]));
		resolved.set(key, value);
		return value;
	});

	const variables = yield* Effect.forEach(
		Object.entries(parseVariables(service.variables)),
		Effect.fnUntraced(function* ([name, text]) {
			return [name, yield* fill(text, [`${service.name}.${name}`])] as const;
		}),
	);
	return { variables: Object.fromEntries(variables), used: [...used] };
});
