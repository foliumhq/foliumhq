import { isLive } from "#api/services/folium";
import { getCliSteps } from "#components/get-cli-steps";

export function getSetupPrompt(projectId: string) {
	const flags = isLive ? ` --project ${projectId}` : "";
	return [
		"Deploy this repo on Folium with its CLI.",
		"",
		...getCliSteps(),
		"",
		`Check that a server is online: folium servers list${flags}`,
		`If none is, run: folium servers add${flags}`,
		"Give me the command it prints, to run as root on my Linux server.",
		"",
		"Folium deploys what is on GitHub, so ask me before you commit and push.",
		`Then run: folium deploy${flags}`,
		"Give me the live URL. If it fails, read the log with folium logs and fix it.",
	].join("\n");
}
