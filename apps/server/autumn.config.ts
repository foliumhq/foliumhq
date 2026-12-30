import { PlanId, plans } from "@foliumhq/api/plan";
import { atmn, feature, plan } from "atmn";

const featureId = "servers";

const servers = feature({
	featureId,
	name: "Servers",
	type: "metered",
	consumable: false,
});

export default {
	...atmn({
		features: [servers],
		plans: PlanId.literals.map((id) => {
			const { name, dollarsPerMonth, serverLimit } = plans[id];
			const isFree = dollarsPerMonth === 0;
			return plan({
				planId: id,
				versionSlug: "v1",
				active: true,
				name,
				group: "main",
				autoEnable: isFree,
				price: isFree ? null : { amount: dollarsPerMonth, interval: "month" },
				items: [{ featureId, included: serverLimit }],
			});
		}),
	}),
	skip_deletions: true,
	skip_version_deletions: true,
};
