import { expect, test } from "bun:test";
import config from "../../autumn.config";

test("pushing the plans never deletes anything else in the Autumn account", () => {
	expect(config).toEqual<unknown>({
		features: [
			{
				feature_id: "servers",
				name: "Servers",
				type: "metered",
				consumable: false,
			},
		],
		plans: [
			{
				plan_id: "free",
				version_slug: "v1",
				active: true,
				name: "Free",
				group: "main",
				auto_enable: true,
				price: null,
				items: [{ feature_id: "servers", included: 1 }],
			},
			{
				plan_id: "hobby",
				version_slug: "v1",
				active: true,
				name: "Hobby",
				group: "main",
				auto_enable: false,
				price: { amount: 5, interval: "month" },
				items: [{ feature_id: "servers", included: 3 }],
			},
			{
				plan_id: "pro",
				version_slug: "v1",
				active: true,
				name: "Pro",
				group: "main",
				auto_enable: false,
				price: { amount: 20, interval: "month" },
				items: [{ feature_id: "servers", included: 10 }],
			},
		],
		migration: { draft: true },
		skip_deletions: true,
		skip_version_deletions: true,
	});
});
