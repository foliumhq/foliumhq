import type { Project } from "#domain/projects/project";

const shipped = (message: string, commit: string, age: string) =>
	({ id: commit, message, commit, status: "live", age }) as const;

const replaced = (message: string, commit: string, age: string) =>
	({ id: commit, message, commit, status: "replaced", age }) as const;

function serviceVariable(key: string, reference: string) {
	return { key, value: `\${{ ${reference} }}` };
}

const addOrderSearch = shipped("Add order search", "7be2c44", "2m ago");

export const demoProject: Project = {
	id: "storefront",
	name: "Storefront",
	environment: "Production",
	branch: "main",
	latestDeployment: addOrderSearch,
	installCommand: "curl -fsSL foliumhq.com/install | sh",
	servers: [
		{
			id: "app-1",
			name: "app-1",
			provider: "Hetzner",
			specs: "4 vCPU · 8 GB",
			loadPercent: 34,
		},
		{
			id: "app-2",
			name: "app-2",
			provider: "DigitalOcean",
			specs: "2 vCPU · 4 GB",
			loadPercent: 52,
		},
		{
			id: "home",
			name: "home",
			provider: "Mini PC",
			specs: "16 GB",
			loadPercent: 12,
		},
	],
	services: [
		{
			id: "web",
			name: "web",
			kind: "site",
			detail: "shop.example.com",
			status: "online",
			position: { column: 0, row: 0 },
			serverIds: ["app-1"],
			latestDeployment: shipped(
				"Show stock on the product page",
				"4f1c2ab",
				"18m ago",
			),
			pastDeployments: [
				replaced("Fix cart total rounding", "9d03e71", "1d ago"),
				replaced("Upgrade to Next.js 16", "b7a4c05", "3d ago"),
			],
			variables: [
				serviceVariable("API_URL", "api.URL"),
				{ key: "NODE_ENV", value: "production" },
			],
			logs: [
				"GET /cart  200  21ms",
				"POST /cart/items  201  44ms",
				"GET /checkout  200  52ms",
			],
			lastLog: "GET /checkout  200  52ms",
		},
		{
			id: "worker",
			name: "worker",
			kind: "worker",
			detail: "Email queue",
			status: "online",
			position: { column: 2, row: 1 },
			serverIds: ["app-2"],
			latestDeployment: shipped("Retry failed emails", "c81e9f2", "1h ago"),
			pastDeployments: [replaced("Send order receipts", "17ac3d0", "5h ago")],
			variables: [
				serviceVariable("DATABASE_URL", "postgres.DATABASE_URL"),
				serviceVariable("REDIS_URL", "redis.REDIS_URL"),
			],
			logs: ["Connected to Redis", "Sent order receipt #1238", "Queue empty"],
			lastLog: "Queue empty",
		},
		{
			id: "api",
			name: "api",
			kind: "api",
			detail: "api.example.com",
			status: "online",
			position: { column: 0, row: 1 },
			serverIds: ["app-1", "app-2"],
			latestDeployment: addOrderSearch,
			pastDeployments: [replaced("Cache product lookups", "31f9a08", "1d ago")],
			variables: [
				serviceVariable("DATABASE_URL", "postgres.DATABASE_URL"),
				serviceVariable("REDIS_URL", "redis.REDIS_URL"),
				{ key: "PORT", value: "8080" },
			],
			logs: [
				"GET /products/88  200  6ms",
				"POST /orders  201  31ms",
				"GET /health  200  1ms",
			],
			lastLog: "GET /health  200  1ms",
		},
		{
			id: "postgres",
			name: "postgres",
			kind: "postgres",
			detail: "16.4 · 20 GB",
			status: "online",
			position: { column: 1, row: 0 },
			serverIds: ["app-1"],
			latestDeployment: shipped("Postgres 16.4", "pg16-4", "2d ago"),
			pastDeployments: [],
			variables: [{ key: "POSTGRES_DB", value: "storefront" }],
			logs: [
				"Checkpoint completed",
				"312 buffers written",
				"Backup finished in 8.2s",
			],
			lastLog: "Backup finished in 8.2s",
		},
		{
			id: "redis",
			name: "redis",
			kind: "redis",
			detail: "7.4 · 1 GB",
			status: "online",
			position: { column: 1, row: 1 },
			serverIds: ["app-2"],
			latestDeployment: shipped("Redis 7.4", "redis-74", "1d ago"),
			pastDeployments: [],
			variables: [],
			logs: ["Background save started", "Snapshot saved to disk"],
			lastLog: "Snapshot saved to disk",
		},
		{
			id: "backups",
			name: "backups",
			kind: "job",
			detail: "Daily at 02:00",
			status: "online",
			position: { column: 2, row: 0 },
			serverIds: ["home"],
			latestDeployment: shipped("Keep 14 days of backups", "e02b6aa", "2h ago"),
			pastDeployments: [],
			variables: [{ key: "KEEP_DAYS", value: "14" }],
			logs: [
				"Connected to Postgres",
				"Stored 1.8 GB on home",
				"Backup complete",
			],
			lastLog: "Backup complete",
		},
	],
	recentServiceIds: ["api", "web", "worker", "backups", "redis", "postgres"],
	connections: [
		{ from: "web", to: "api" },
		{ from: "api", to: "postgres" },
		{ from: "api", to: "redis" },
		{ from: "postgres", to: "backups" },
		{ from: "postgres", to: "worker" },
		{ from: "redis", to: "worker" },
	],
};
