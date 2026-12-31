import { isLive } from "#api/services/folium";

export const getCliSteps = () => [
	"If you don’t have the folium command, run: curl -fsSL https://foliumhq.com/cli.sh | sh",
	"It may install to ~/.local/bin, so add that to PATH in this shell. Then run: folium agent install",
	`If you’re not logged in, run: folium login --json --url ${isLive ? location.origin : "https://app.foliumhq.com"}`,
	"Give me the url and the code it prints, then run its next command.",
];
