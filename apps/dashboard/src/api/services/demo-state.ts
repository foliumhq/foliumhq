import type { Phase } from "@foliumhq/api/deployment";
import type { Domain } from "@foliumhq/api/domain";
import type { Service, ServiceSource } from "@foliumhq/api/project";
import { DateTime } from "effect";
import type { DemoState } from "./demo-handlers";
import { demoOrganizations } from "./demo-organizations";

const deployedAt = DateTime.makeUnsafe("2026-12-17T14:02:00Z");

export function done(
	where: string,
	seconds: number,
	startedAt = deployedAt,
): Phase {
	return {
		status: "done",
		where,
		startedAt,
		finishedAt: DateTime.add(startedAt, { seconds }),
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

export function toInternalAddress({
	name,
	port,
}: Pick<Service, "name" | "port">) {
	return port === null ? null : `${name}.folium.internal:${port}`;
}

function repo(name: string, directory: string, summary: string): ServiceSource {
	return {
		_tag: "Repo",
		repo: `acme/${name}`,
		branch: "main",
		directory,
		summary,
	};
}

function liveService(
	projectId: string,
	service: Pick<Service, "name" | "kind" | "source" | "port" | "position"> & {
		serverIds: ReadonlyArray<string>;
		domains: ReadonlyArray<string>;
		sha: string;
		message: string;
	},
): Service {
	const id = `${projectId}-${service.name}`;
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
		settings: { startCommand: null, healthPath: null },
		deploysOnPush: true,
		domains: service.domains.map(liveDomain),
		publicPorts: [],
		internalAddress: toInternalAddress(service),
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
		isServing: true,
		isServerOffline: false,
		previewUrl: null,
	};
}

function withFailedStart(service: Service): Service {
	if (service.deployment === null) return service;
	return {
		...service,
		isServing: false,
		deployment: {
			...service.deployment,
			status: "failed",
			start: { ...service.deployment.start, status: "failed" },
			error: "It stopped before opening port 8080",
		},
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
	isOwn: true,
}));

export const demoState: Omit<DemoState, "pastDeployments" | "logs"> = {
	...demoOrganizations,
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
				liveService("storefront", {
					name: "web",
					kind: "site",
					source: repo("storefront", "apps/web", "Next.js"),
					port: 3000,
					position: { column: 0, row: 0 },
					serverIds: ["app-1"],
					domains: ["shop.example.com"],
					sha: "4f1c2ab",
					message: "Show stock on the product page",
				}),
				liveService("storefront", {
					name: "api",
					kind: "api",
					source: repo("storefront", "apps/api", "Bun"),
					port: 8080,
					position: { column: 0, row: 1 },
					serverIds: ["app-1", "app-2"],
					domains: ["api.example.com"],
					sha: "7be2c44",
					message: "Add order search",
				}),
				liveService("storefront", {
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
				liveService("storefront", {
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
				liveService("storefront", {
					name: "backups",
					kind: "job",
					source: repo("storefront", "apps/backups", "Daily at 02:00"),
					port: null,
					position: { column: 2, row: 0 },
					serverIds: ["home"],
					domains: [],
					sha: "e02b6aa",
					message: "Keep 14 days of backups",
				}),
				liveService("storefront", {
					name: "worker",
					kind: "worker",
					source: repo("storefront", "apps/worker", "Email queue"),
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
		{
			id: "docs",
			name: "Docs",
			organizationId: "acme",
			services: [
				liveService("docs", {
					name: "docs",
					kind: "site",
					source: repo("docs", "", "Astro"),
					port: 4321,
					position: { column: 0, row: 0 },
					serverIds: ["app-2"],
					domains: ["docs.example.com"],
					sha: "a90d3e1",
					message: "Explain backups",
				}),
			],
			connections: [],
			imports: [],
		},
		{
			id: "blog",
			name: "Blog",
			organizationId: "acme",
			services: [
				liveService("blog", {
					name: "blog",
					kind: "site",
					source: repo("blog", "", "Next.js"),
					port: 3000,
					position: { column: 0, row: 0 },
					serverIds: ["home"],
					domains: ["blog.example.com"],
					sha: "5c07ab9",
					message: "Post about the new checkout",
				}),
				liveService("blog", {
					name: "postgres",
					kind: "database",
					source: { _tag: "Database", engine: "postgres", version: "16.4" },
					port: 5432,
					position: { column: 1, row: 0 },
					serverIds: ["home"],
					domains: [],
					sha: "pg16-4",
					message: "Postgres 16.4",
				}),
			],
			connections: [{ from: "blog-blog", to: "blog-postgres" }],
			imports: [],
		},
		{
			id: "analytics",
			name: "Analytics",
			organizationId: "acme",
			services: [
				liveService("analytics", {
					name: "customer-lifetime-value-charts-for-the-marketing-team",
					kind: "site",
					source: repo("analytics", "apps/charts", "Vite"),
					port: 5173,
					position: { column: 0, row: 0 },
					serverIds: ["app-1"],
					domains: ["stats.example.com"],
					sha: "19fe07c",
					message: "Compare two months",
				}),
				withFailedStart(
					liveService("analytics", {
						name: "ingest",
						kind: "api",
						source: repo("analytics", "apps/ingest", "Bun"),
						port: 8080,
						position: { column: 0, row: 1 },
						serverIds: ["app-1"],
						domains: [],
						sha: "e6d14b2",
						message: "Read events in batches",
					}),
				),
				liveService("analytics", {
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
			],
			connections: [
				{
					from: "analytics-customer-lifetime-value-charts-for-the-marketing-team",
					to: "analytics-postgres",
				},
				{ from: "analytics-ingest", to: "analytics-postgres" },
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
	deletedServices: [],
	deletedServers: [],
	variables: new Map([
		[
			"storefront-api",
			[
				`DATABASE_URL=\${{postgres.DATABASE_URL}}`,
				`REDIS_URL=\${{redis.REDIS_URL}}`,
				"SESSION_SECRET=9f2c1e7a4b60d3",
				"LOG_LEVEL=info",
			].join("\n"),
		],
	]),
	suggestions: new Map([
		[
			"storefront-api",
			[
				{
					name: "STRIPE_SECRET_KEY",
					place: ".env.example:4",
					isRequired: true,
					secretLength: null,
				},
				{
					name: "WEBHOOK_SECRET",
					place: ".env.example:6",
					isRequired: true,
					secretLength: 64,
				},
				{
					name: "RESEND_API_KEY",
					place: "src/email/send-receipt.ts:9",
					isRequired: false,
					secretLength: null,
				},
				{
					name: "SENTRY_DSN",
					place: "src/main.ts:12",
					isRequired: false,
					secretLength: null,
				},
			],
		],
	]),
	deploymentCount: 0,
};
