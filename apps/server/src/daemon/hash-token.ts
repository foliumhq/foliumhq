import { sql } from "drizzle-orm";

export const hashToken = (token: string) =>
	sql<string>`encode(sha256(convert_to(${token}, 'UTF8')), 'hex')`;
