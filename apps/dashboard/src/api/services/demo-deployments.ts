import type { Deployment, LogLine, Phase } from "@foliumhq/api/deployment";
import type { Service } from "@foliumhq/api/project";
import { phaseNames } from "@foliumhq/api/service-status";
import { DateTime } from "effect";
import type { DemoState } from "./demo-handlers";
import { demoState, done } from "./demo-state";

export const phaseLogs: Record<LogLine["phase"], ReadonlyArray<string>> = {
	build: [
		"Cloned the repo",
		"Found a Bun app",
		"bun install --frozen-lockfile",
		"bun run build",
		"438 modules transformed",
		"Image ready, 84 MB",
	],
	deploy: ["Sending the image", "84 of 84 MB"],
	start: ["bun run start", "Listening", "Checking GET /"],
};

const appLogs: Record<Service["kind"], ReadonlyArray<string>> = {
	site: ["Ready on port 3000", "GET / 200 in 41ms", "GET /cart 200 in 18ms"],
	api: ["Listening on port 8080", "GET /orders 200 in 12ms"],
	worker: ["Waiting for jobs", "Sent 14 emails"],
	database: ["Ready to accept connections"],
	job: ["Next backup at 02:00"],
};

function makePastDeployment(
	serviceId: string,
	past: {
		sha: string;
		message: string;
		day: string;
		status: "failed" | "replaced";
	},
): Deployment {
	const hasFailed = past.status === "failed";
	const createdAt = DateTime.makeUnsafe(`2026-12-${past.day}T09:20:00Z`);
	const pending: Phase = {
		status: "pending",
		where: null,
		startedAt: null,
		finishedAt: null,
	};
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
	kind: Service["kind"],
): ReadonlyArray<LogLine> {
	const phases = {
		build: kind === "database" ? [] : phaseLogs.build,
		deploy: phaseLogs.deploy,
		start: status === "failed" ? phaseLogs.start.slice(0, 1) : appLogs[kind],
	};
	const shown =
		build.status === "failed"
			? phases.build
					.slice(0, 4)
					.concat("src/cart.tsx:41:9: error: Cart is not exported")
					.map((text) => ({ phase: "build", text }) as const)
			: phaseNames.flatMap((phase) =>
					phases[phase].map((text) => ({ phase, text })),
				);
	return shown.map((entry, line) => ({
		...entry,
		line,
		at: DateTime.add(createdAt, { seconds: line * 5 }),
	}));
}

const pastDeployments: ReadonlyArray<Deployment> = [
	makePastDeployment("storefront-web", {
		sha: "b83d0e7",
		message: "Try the new cart",
		day: "16",
		status: "failed",
	}),
	makePastDeployment("storefront-web", {
		sha: "91c5fa2",
		message: "Load product photos faster",
		day: "14",
		status: "replaced",
	}),
	makePastDeployment("storefront-api", {
		sha: "2da9b10",
		message: "Return prices in cents",
		day: "15",
		status: "replaced",
	}),
];

export const demoDeployments: Pick<DemoState, "pastDeployments" | "logs"> = {
	pastDeployments,
	logs: new Map(
		demoState.projects
			.flatMap(({ services }) => services)
			.flatMap(({ id, kind, deployment }) =>
				[deployment ?? [], pastDeployments]
					.flat()
					.filter(({ serviceId }) => serviceId === id)
					.map((logged) => [logged.id, getLogLines(logged, kind)] as const),
			),
	),
};
