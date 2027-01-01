import type { Deployment, LogLine } from "@foliumhq/api/deployment";
import {
	getPhaseStatus,
	type PhaseName,
	phaseNames,
} from "@foliumhq/api/service-status";
import { getCliSteps } from "#components/get-cli-steps";
import { highlightLog } from "./components/highlight-log";

const failedSteps: Record<PhaseName, string> = {
	build: "failed to build",
	deploy: "failed to deploy",
	start: "failed to start",
};

const getPlainText = ({ text }: LogLine) =>
	highlightLog(text)
		.map((token) => token.text)
		.join("");

type Failure = {
	projectId: string;
	service: { id: string; name: string };
	deployment: Deployment;
	isLatest: boolean;
	lines: ReadonlyArray<LogLine>;
};

export function getFixPrompt({
	projectId,
	service,
	deployment,
	isLatest,
	lines,
}: Failure) {
	const { id, commit, error } = deployment;
	const phase = phaseNames.find(
		(name) => getPhaseStatus(deployment, name) === "failed",
	);
	const logsCommand = `folium logs ${service.id} --project ${projectId}`;
	return [
		`${service.name} ${phase === undefined ? "failed" : failedSteps[phase]} on Folium. Find out why and fix it.`,
		"",
		commit !== null && `Commit: ${commit.sha.slice(0, 7)} ${commit.message}`,
		`Error: ${error ?? "Failed"}`,
		"",
		lines.length > 0 && "Log, oldest line first:",
		...lines.map(getPlainText),
		lines.length > 0 && "",
		`For the whole log, run: ${isLatest ? logsCommand : `${logsCommand} --deployment ${id}`}`,
		...getCliSteps(),
	]
		.filter((line) => line !== false)
		.join("\n");
}
