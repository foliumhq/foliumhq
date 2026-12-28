import { expect, test } from "bun:test";
import { demoProject } from "#projects/services/demo-project";
import { getPlacements } from "./placement";

test("a service on two servers gets one card and one replica, replicas last", () => {
	const placements = getPlacements(demoProject);

	expect(placements.map(({ key }) => key)).toEqual([
		"web@app-1",
		"api@app-1",
		"postgres@app-1",
		"redis@app-2",
		"backups@home",
		"worker@app-2",
		"api@app-2",
	]);
	expect(placements.at(-1)).toMatchObject({
		isReplica: true,
		serverIndex: 1,
		slot: 1,
	});
});
