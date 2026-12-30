import { deploymentLabels } from "@foliumhq/api/service-status";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { formatDay } from "../format-day";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const deployments = Command.make(
	"deployments",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("deployments")(function* ({ service, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: serviceId, name } = yield* findService(
			yield* openProject(wanted),
			service,
		);
		const found = yield* readNow(folium.Deployments({ serviceId }));
		yield* output.print(
			{ deployments: found },
			found.length === 0
				? `${name} has no deployments yet`
				: formatTable(
						found.map(({ id, status, createdAt, commit }) => [
							id,
							deploymentLabels[status],
							formatDay(createdAt),
							commit === null
								? ""
								: `${commit.sha.slice(0, 7)} ${commit.message}`,
						]),
					),
		);
	}),
).pipe(
	Command.withDescription("List a service’s last 50 deployments, newest first"),
	Command.provide(Folium.layer),
);
