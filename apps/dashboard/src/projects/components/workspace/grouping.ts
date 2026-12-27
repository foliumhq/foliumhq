import { Schema } from "effect";

export const Grouping = Schema.Literals(["services", "servers"]);
export type Grouping = typeof Grouping.Type;
