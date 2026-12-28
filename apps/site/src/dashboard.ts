export const dashboardUrl =
	import.meta.env.VITE_DASHBOARD_URL ??
	(import.meta.env.DEV ? "http://localhost:3002" : "https://app.foliumhq.com");
