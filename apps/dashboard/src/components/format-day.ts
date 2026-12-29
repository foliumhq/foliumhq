import { DateTime } from "effect";

export const formatDay = (day: DateTime.Utc) =>
	DateTime.formatLocal(day, { month: "short", day: "numeric" });
