import type { Deployment, LogLine } from "@foliumhq/api/deployment";
import type { Service } from "@foliumhq/api/project";
import { phaseNames } from "@foliumhq/api/service-status";
import { DateTime } from "effect";
import type { DemoState } from "./demo-handlers";
import { demoState, done, pending } from "./demo-state";

const phaseLogs: Record<LogLine["phase"], ReadonlyArray<string>> = {
	build: [
		"Cloned the repo",
		"Found a Bun app",
		"bun install --frozen-lockfile",
		"bun run build",
		"438 modules transformed",
		"Image ready, 84 MB",
	],
	deploy: ["Receiving the image from Folium", "Image ready"],
	start: ["bun run start", "Listening", "Checking GET /"],
};

const settledBuildLog: ReadonlyArray<string> = [
	...phaseLogs.build.slice(0, 2),
	"resolve docker.io/oven/bun:1.4@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183 0.1s done",
	...Array.from(
		{ length: 240 },
		(_, index) => `Pulling oven/bun:1.4, ${index + 1} of 240 MB`,
	),
	...phaseLogs.build.slice(2),
];

const appLogs: Record<Service["kind"], ReadonlyArray<string>> = {
	site: [
		"Ready on port 3000",
		"GET / 200 in 41ms",
		...Array.from(
			{ length: 120 },
			(_, index) => `GET /products/${1001 + index} 200 in 23ms`,
		),
		"GET /cart 200 in 18ms",
	],
	api: ["Listening on port 8080", "GET /orders 200 in 12ms"],
	worker: ["Waiting for jobs", "Sent 14 emails"],
	database: ["Ready to accept connections"],
	job: ["Next backup at 02:00"],
};

function getAppLog({ kind, source }: Pick<Service, "kind" | "source">) {
	return source._tag === "Image" ? ["Starting server at :8080"] : appLogs[kind];
}

export function getPhaseLogs(
	service: Pick<Service, "kind" | "source">,
): typeof phaseLogs {
	const { source } = service;
	if (source._tag === "Repo") return phaseLogs;
	const image =
		source._tag === "Image"
			? source.image
			: `${source.engine}:${source.version}-alpine`;
	return {
		build: [],
		deploy: [`Pulling ${image}`, "Image ready"],
		start: getAppLog(service),
	};
}

function makePastDeployment(
	serviceId: string,
	past: {
		sha: string;
		message: string;
		createdAt: DateTime.Utc;
		status: "failed" | "replaced";
	},
): Deployment {
	const { createdAt } = past;
	const hasFailed = past.status === "failed";
	return {
		id: `${serviceId}-${past.sha}`,
		serviceId,
		commit: { sha: past.sha, message: past.message, branch: "main" },
		status: past.status,
		build: {
			...done("Folium", 52, createdAt),
			status: hasFailed ? "failed" : "done",
		},
		deploy: hasFailed ? pending : done("app-1", 8, createdAt),
		start: hasFailed ? pending : done("app-1", 4, createdAt),
		error: hasFailed ? "Build exited with code 1" : null,
		createdAt,
	};
}

function getLogLines(
	{ status, build, createdAt }: Deployment,
	service: Service,
): ReadonlyArray<LogLine> {
	const { build: buildLog, deploy, start } = getPhaseLogs(service);
	const phases = {
		build: buildLog.length === 0 ? [] : settledBuildLog,
		deploy,
		start: status === "failed" ? start.slice(0, 1) : getAppLog(service),
	};
	const shown =
		build.status === "failed"
			? phases.build
					.slice(0, -2)
					.concat("src/cart.tsx:41:9: error: Cart is not exported")
					.map((text) => ({ phase: "build", text }) as const)
			: phaseNames.flatMap((phase) =>
					phases[phase].map((text) => ({ phase, text })),
				);
	return shown.map((entry, line) => ({
		...entry,
		line,
		at: DateTime.add(createdAt, { milliseconds: line * 200 }),
	}));
}

const olderMessages = [
	"Merge gift-cards into main",
	"Fix the cart total when a coupon is removed",
	"Update dependencies",
	"Remember the last shipping address",
	"Merge search-filters into main",
	"Show sold out sizes in gray",
];

const pastDeployments: ReadonlyArray<Deployment> = [
	makePastDeployment("storefront-web", {
		sha: "b83d0e7",
		message: "Try the new cart",
		createdAt: DateTime.makeUnsafe("2026-12-16T09:20:00Z"),
		status: "failed",
	}),
	makePastDeployment("storefront-web", {
		sha: "91c5fa2",
		message:
			"Load product photos faster by asking for the size each screen shows instead of the original upload",
		createdAt: DateTime.makeUnsafe("2026-12-14T09:20:00Z"),
		status: "replaced",
	}),
	...Array.from({ length: 8 }, () => olderMessages)
		.flat()
		.map((message, index) =>
			makePastDeployment("storefront-web", {
				sha: (0x3c0_9a51 + index * 7919).toString(16),
				message,
				createdAt: DateTime.makeUnsafe(
					Date.UTC(2026, 11, 13, 16 - index * 7, (index * 17) % 60),
				),
				status: index % 9 === 4 ? "failed" : "replaced",
			}),
		),
	makePastDeployment("storefront-api", {
		sha: "2da9b10",
		message: "Return prices in cents",
		createdAt: DateTime.makeUnsafe("2026-12-15T09:20:00Z"),
		status: "replaced",
	}),
];

export const demoDeployments: Pick<DemoState, "pastDeployments" | "logs"> = {
	pastDeployments,
	logs: new Map(
		demoState.projects
			.flatMap(({ services }) => services)
			.flatMap((service) =>
				[service.deployment ?? [], pastDeployments]
					.flat()
					.filter(({ serviceId }) => serviceId === service.id)
					.map((logged) => [logged.id, getLogLines(logged, service)] as const),
			),
	),
};
