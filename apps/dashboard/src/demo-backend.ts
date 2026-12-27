import { Layer } from "effect";
import { demoRollout } from "#deployments/services/demo-rollout";
import { Deployments } from "#deployments/services/deployments";
import { demoProject } from "#projects/services/demo-project";
import { Projects } from "#projects/services/projects";

export const DemoBackend = Layer.mergeAll(
	Projects.layerMemory([demoProject]),
	Deployments.layerMemory([demoRollout]),
);
