import { getCliSteps } from "#components/get-cli-steps";

export const getSetupPrompt = (projectId: string) =>
	[
		"Deploy this repo on Folium with its CLI.",
		"",
		...getCliSteps(),
		"",
		`Check that a server is online: folium servers list --project ${projectId}`,
		`If none is, run: folium servers add --project ${projectId}`,
		"Give me the command it prints, to run as root on my Linux server.",
		"",
		"Folium deploys what is on GitHub, so ask me before you commit and push.",
		`Then run: folium deploy --project ${projectId}`,
		"Give me the live URL. If it fails, read the log with folium logs and fix it.",
	].join("\n");
