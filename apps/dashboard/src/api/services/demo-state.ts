import type { Phase } from "@foliumhq/api/deployment";
import type { Domain } from "@foliumhq/api/domain";
import type { Service, ServiceSource } from "@foliumhq/api/project";
import { DateTime } from "effect";
import type { DemoState } from "./demo-handlers";

const deployedAt = DateTime.makeUnsafe("2026-12-17T14:02:00Z");

function done(where: string, seconds: number): Phase {
	return {
		status: "done",
		where,
		startedAt: deployedAt,
		finishedAt: DateTime.add(deployedAt, { seconds }),
	};
}

function liveDomain(name: string): Domain {
	return {
		id: name,
		name,
		isFolium: false,
		status: "live",
		dnsHost: null,
		records: [],
		error: null,
	};
}

function repo(directory: string, summary: string): ServiceSource {
	return {
		_tag: "Repo",
		repo: "acme/storefront",
		branch: "main",
		directory,
		summary,
	};
}

function liveService(
	service: Pick<Service, "name" | "kind" | "source" | "port" | "position"> & {
		serverIds: ReadonlyArray<string>;
		domains: ReadonlyArray<string>;
		sha: string;
		message: string;
	},
): Service {
	const id = `storefront-${service.name}`;
	const where = service.serverIds.join(" · ");
	return {
		id,
		importId: null,
		name: service.name,
		kind: service.kind,
		source: service.source,
		port: service.port,
		position: service.position,
		placement: { isAutomatic: true, serverIds: service.serverIds },
		domains: service.domains.map(liveDomain),
		deployment: {
			id: `${id}-live`,
			serviceId: id,
			commit: { sha: service.sha, message: service.message, branch: "main" },
			status: "live",
			build: done("Folium", 48),
			deploy: done(where, 9),
			start: done(where, 4),
			error: null,
			createdAt: deployedAt,
		},
		previewUrl: null,
	};
}

export const demoRepos = [
	{ fullName: "foliumhq/foliumhq", language: "TypeScript", day: "28" },
	{ fullName: "foliumhq/docs", language: "MDX", day: "25" },
	{ fullName: "foliumhq/install", language: "Shell", day: "19" },
	{ fullName: "foliumhq/railpack-examples", language: "Go", day: "02" },
].map(({ day, ...repo }) => ({
	...repo,
	pushedAt: DateTime.makeUnsafe(`2026-12-${day}T10:00:00Z`),
	isPrivate: false,
}));

export const demoState: DemoState = {
	projects: [
		{
			id: "website",
			name: "website",
			organizationId: "folium",
			services: [],
			connections: [],
			imports: [],
		},
		{
			id: "storefront",
			name: "Storefront",
			organizationId: "acme",
			services: [
				liveService({
					name: "web",
					kind: "site",
					source: repo("apps/web", "Next.js"),
					port: 3000,
					position: { column: 0, row: 0 },
					serverIds: ["app-1"],
					domains: ["shop.example.com"],
					sha: "4f1c2ab",
					message: "Show stock on the product page",
				}),
				liveService({
					name: "api",
					kind: "api",
					source: repo("apps/api", "Bun"),
					port: 8080,
					position: { column: 0, row: 1 },
					serverIds: ["app-1", "app-2"],
					domains: ["api.example.com"],
					sha: "7be2c44",
					message: "Add order search",
				}),
				liveService({
					name: "postgres",
					kind: "database",
					source: { _tag: "Database", engine: "postgres", version: "16.4" },
					port: 5432,
					position: { column: 1, row: 0 },
					serverIds: ["app-1"],
					domains: [],
					sha: "pg16-4",
					message: "Postgres 16.4",
				}),
				liveService({
					name: "redis",
					kind: "database",
					source: { _tag: "Database", engine: "redis", version: "7.4" },
					port: 6379,
					position: { column: 1, row: 1 },
					serverIds: ["app-2"],
					domains: [],
					sha: "redis-74",
					message: "Redis 7.4",
				}),
				liveService({
					name: "backups",
					kind: "job",
					source: repo("apps/backups", "Daily at 02:00"),
					port: null,
					position: { column: 2, row: 0 },
					serverIds: ["home"],
					domains: [],
					sha: "e02b6aa",
					message: "Keep 14 days of backups",
				}),
				liveService({
					name: "worker",
					kind: "worker",
					source: repo("apps/worker", "Email queue"),
					port: null,
					position: { column: 2, row: 1 },
					serverIds: ["app-2"],
					domains: [],
					sha: "c81e9f2",
					message: "Retry failed emails",
				}),
			],
			connections: [
				{ from: "storefront-web", to: "storefront-api" },
				{ from: "storefront-api", to: "storefront-postgres" },
				{ from: "storefront-api", to: "storefront-redis" },
				{ from: "storefront-postgres", to: "storefront-backups" },
				{ from: "storefront-postgres", to: "storefront-worker" },
				{ from: "storefront-redis", to: "storefront-worker" },
			],
			imports: [],
		},
	],
	servers: [
		{
			id: "app-1",
			organizationId: "acme",
			name: "app-1",
			provider: "vultr",
			location: "Frankfurt",
			specs: "4 vCPU · 8 GB",
			status: "online",
			freePercent: 66,
			error: null,
		},
		{
			id: "app-2",
			organizationId: "acme",
			name: "app-2",
			provider: "digitalocean",
			location: "New York",
			specs: "2 vCPU · 4 GB",
			status: "online",
			freePercent: 48,
			error: null,
		},
		{
			id: "home",
			organizationId: "acme",
			name: "home",
			provider: "own",
			location: "Mini PC",
			specs: "16 GB",
			status: "online",
			freePercent: 88,
			error: null,
		},
	],
	variables: new Map([
		[
			"storefront-api",
			`DATABASE_URL=\${{postgres.DATABASE_URL}}\nREDIS_URL=\${{redis.REDIS_URL}}`,
		],
	]),
	logs: new Map(),
	deploymentCount: 0,
};
