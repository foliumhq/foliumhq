import type { Answers } from "../daemon/protocol";

export type Router = "stable-port" | "changing-port" | "blocks-udp" | "unknown";

const getEndpoints = (answers: Answers) =>
	Object.values(answers).filter((endpoint) => endpoint !== null);

export const findRouter = (answers: Answers): Router => {
	const endpoints = getEndpoints(answers);
	if (new Set(endpoints).size > 1) return "changing-port";
	if (endpoints.length > 1) return "stable-port";
	const isSilent = endpoints.length === 0 && Object.keys(answers).length > 1;
	return isSilent ? "blocks-udp" : "unknown";
};

export const findEndpoint = (answers: Answers) =>
	findRouter(answers) === "changing-port"
		? null
		: (getEndpoints(answers)[0] ?? null);
