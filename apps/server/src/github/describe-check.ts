import type { PhaseName } from "@foliumhq/api/service-status";
import type { deployments } from "../db/deploy-tables";

type Progress = Pick<
	typeof deployments.$inferSelect,
	"status" | "build" | "deploy" | "start"
>;

const failedTitles: Record<PhaseName, string> = {
	build: "Failed to build",
	deploy: "Failed to deploy",
	start: "Failed to start",
};

const publicErrors = [
	/^Build exited with code \d+$/,
	/^The build stopped unexpectedly$/,
	/^The build took over 15 minutes$/,
	/^It stopped right after starting\. The logs say why\.$/,
	/^It started, but never answered on its port\.$/,
];

const getFailedPhase = ({ build, deploy }: Progress): PhaseName => {
	if (build.status !== "done") return "build";
	return deploy.status === "done" ? "start" : "deploy";
};

const getRunningTitle = ({ build, deploy }: Progress) => {
	if (build.status !== "done") return "Building";
	if (deploy.status === "waiting") return "Waiting to deploy";
	return deploy.status === "done" ? "Starting" : "Deploying";
};

export const describeCheck = (deployment: Progress) => {
	switch (deployment.status) {
		case "running":
			return { title: getRunningTitle(deployment), conclusion: null };
		case "failed":
			return {
				title: failedTitles[getFailedPhase(deployment)],
				conclusion: "failure",
			};
		case "cancelled":
			return { title: "Cancelled", conclusion: "cancelled" };
		case "live":
		case "replaced":
			return { title: "Deployed", conclusion: "success" };
	}
};

export const findPublicError = (error: string | null) =>
	publicErrors.some((known) => known.test(error ?? "")) ? error : null;
