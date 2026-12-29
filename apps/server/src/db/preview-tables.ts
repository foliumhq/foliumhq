import { bytea, snakeCase, text } from "drizzle-orm/pg-core";
import { services } from "./project-tables";

export const previews = snakeCase.table("previews", {
	serviceId: text()
		.primaryKey()
		.references(() => services.id, { onDelete: "cascade" }),
	deploymentId: text().notNull(),
	image: bytea(),
});
