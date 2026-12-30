import type { Server } from "@foliumhq/api/server";

export const serverStatuses: Record<Server["status"], string> = {
	creating: "Creating",
	connecting: "Connecting",
	online: "Online",
	offline: "Offline",
	failed: "Failed",
};
