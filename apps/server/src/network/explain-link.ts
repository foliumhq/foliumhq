import type { servers } from "../db/deploy-tables";

type Side = Pick<typeof servers.$inferSelect, "name" | "router">;

export const explainLink = (first: Side, second: Side) => {
	const sides = [first, second];
	const blocked = sides.find(({ router }) => router === "blocks-udp");
	if (blocked !== undefined) {
		return `${blocked.name}’s network blocks outgoing UDP. Allow it`;
	}
	const changing = sides.filter(({ router }) => router === "changing-port");
	const [changer] = changing;
	const other = sides.find((side) => side !== changer);
	if (changer === undefined || other === undefined) {
		return "Something between them blocks UDP. Allow outgoing UDP on both";
	}
	return changing.length > 1
		? "Both networks change ports for every connection. Give one of them a public IP"
		: `${changer.name}’s network changes ports for every connection. Allow incoming UDP 51840 on ${other.name}`;
};
