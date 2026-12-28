export const dashboardUrl =
	import.meta.env.VITE_DASHBOARD_URL?.trim() ||
	(import.meta.env.DEV ? "http://localhost:3002" : undefined);
