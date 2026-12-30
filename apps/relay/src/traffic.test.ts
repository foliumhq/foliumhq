import { expect, test } from "bun:test";
import { addTraffic } from "./traffic";

test("traffic adds up per server, through a new day and a new month", () => {
	const empty = { month: "", bytes: {} };
	const day = new Map([
		["a.shop.com", 100],
		["a.tcp-20001", 50],
		["b.blog.com", 7],
	]);
	const first = addTraffic(empty, "2026-12", new Map(), day);
	expect(first.bytes).toEqual({ a: 150, b: 7 });
	expect(addTraffic(first, "2026-12", day, day)).toEqual(first);

	const nextDay = new Map([["a.shop.com", 30]]);
	const second = addTraffic(first, "2026-12", day, nextDay);
	expect(second.bytes).toEqual({ a: 180, b: 7 });
	expect(addTraffic(second, "2027-01", day, nextDay).bytes).toEqual({ a: 30 });
});
