import type { LinkProblem } from "@foliumhq/api/server";
import type { servers } from "../db/deploy-tables";

type Side = typeof servers.$inferSelect;

type Explanation = Pick<LinkProblem, "message" | "fix"> & {
	readonly server: Side;
};

export const explainLink = (first: Side, second: Side): Explanation => {
	const sides = [first, second];
	const blocked = sides.find(({ router }) => router === "blocks-udp");
	if (blocked !== undefined) {
		return {
			message: `Allow outgoing UDP on ${blocked.name}’s network`,
			server: blocked,
			fix: "allow-udp",
		};
	}
	const changing = sides.filter(({ router }) => router === "changing-port");
	const [changer] = changing;
	const other = sides.find((side) => side !== changer);
	if (changer === undefined || other === undefined) {
		return {
			message: "Check that both of their networks allow outgoing UDP",
			server: first,
			fix: "allow-udp-on-both",
		};
	}
	return changing.length > 1
		? {
				message: "Give one of them a public IP and open UDP port 51840 on it",
				server: first,
				fix: "add-public-ip",
			}
		: {
				message: `Open UDP port 51840 on ${other.name}`,
				server: other,
				fix: "open-port",
			};
};
