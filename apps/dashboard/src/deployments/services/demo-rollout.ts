import type { Rollout } from "#domain/deployments/rollout";

export const demoRollout: Rollout = {
	projectId: "storefront",
	serviceId: "api",
	commit: "7be2c44",
	steps: [
		{ kind: "building", serverId: null, label: "Building API" },
		{ kind: "deploying", serverId: "app-1", label: "Deploying to app-1" },
		{ kind: "checking", serverId: "app-1", label: "Checking app-1" },
		{ kind: "deploying", serverId: "app-2", label: "Deploying to app-2" },
		{ kind: "checking", serverId: "app-2", label: "Checking app-2" },
		{ kind: "live", serverId: null, label: "Live on both servers" },
	],
	currentStep: 0,
	status: "running",
};
