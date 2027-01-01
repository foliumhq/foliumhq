import type { servers } from "../db/deploy-tables";

type Side = Pick<typeof servers.$inferSelect, "name" | "router">;

export const explainLink = (first: Side, second: Side) => {
	const sides = [first, second];
	const blocked = sides.find(({ router }) => router === "blocks-udp");
	if (blocked !== undefined) {
		return `Allow outgoing UDP on ${blocked.name}’s network`;
	}
	const changing = sides.filter(({ router }) => router === "changing-port");
	const [changer] = changing;
	const other = sides.find((side) => side !== changer);
	if (changer === undefined || other === undefined) {
		return "Check that both of their networks allow outgoing UDP";
	}
	return changing.length > 1
		? "Give one of them a public IP and open UDP port 51840 on it"
		: `Open UDP port 51840 on ${other.name}`;
};
