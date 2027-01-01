import type { DatabaseEngine } from "@foliumhq/api/project";

export const getPostgresUrl = (
	address: string,
	password: string,
	user = "postgres",
) => `postgresql://${user}:${password}@${address}/postgres?sslmode=disable`;

type Database = {
	readonly version: string;
	readonly port: number;
	readonly volumePath: string;
	readonly passwordVariable: string;
	readonly urlVariable: string;
	readonly getValues: (
		address: string,
		password: string,
	) => Record<string, string>;
};

export const databases: Record<DatabaseEngine, Database> = {
	postgres: {
		version: "18",
		port: 5432,
		volumePath: "/var/lib/postgresql",
		passwordVariable: "POSTGRES_PASSWORD",
		urlVariable: "DATABASE_URL",
		getValues: (address, password) => ({
			DATABASE_URL: getPostgresUrl(address, password),
			USER: "postgres",
			PASSWORD: password,
			DATABASE: "postgres",
		}),
	},
	redis: {
		version: "8",
		port: 6379,
		volumePath: "/data",
		passwordVariable: "REDIS_PASSWORD",
		urlVariable: "REDIS_URL",
		getValues: (address, password) => ({
			REDIS_URL: `redis://default:${password}@${address}`,
			USER: "default",
			PASSWORD: password,
		}),
	},
};
