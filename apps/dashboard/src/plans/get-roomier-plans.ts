import { type Plan, PlanId, plans } from "@foliumhq/api/plan";

export const getRoomierPlans = ({ id: currentId, serverCount }: Plan) =>
	PlanId.literals.filter(
		(id) => id !== currentId && plans[id].serverLimit > serverCount,
	);
