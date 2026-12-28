import { Cause, Predicate } from "effect";
import { isSqlError } from "effect/sql/SqlError";

export const isConflict = (error: unknown): boolean => {
	if (isSqlError(error)) {
		return ["SerializationError", "DeadlockError"].includes(error.reason._tag);
	}
	if (Cause.isCause(error)) {
		return error.reasons.some(
			(reason) =>
				(Cause.isFailReason(reason) && isConflict(reason.error)) ||
				(Cause.isDieReason(reason) && isConflict(reason.defect)),
		);
	}
	return Predicate.hasProperty(error, "cause") && isConflict(error.cause);
};
