import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

export const SaveLastOrganization = Command.make(
	"SaveLastOrganization",
	{ args: { organizationId: Schema.String } },
	({ organizationId }) =>
		Effect.try(() =>
			localStorage.setItem("last-organization", organizationId),
		).pipe(Effect.ignore),
);

export const ReadLastOrganization = Command.make(
	"ReadLastOrganization",
	{ args: {} },
	() =>
		Effect.try(() => localStorage.getItem("last-organization")).pipe(
			Effect.orElseSucceed(() => null),
		),
);
