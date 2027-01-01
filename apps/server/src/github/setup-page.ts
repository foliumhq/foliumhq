export const makeSetupPage = (
	{ origin, hostname }: URL,
	state: string,
	organization: string | null,
) => {
	const isPublic = hostname !== "localhost";
	const manifest = {
		name: `Folium ${hostname}`.slice(0, 34),
		url: origin,
		redirect_url: `${origin}/api/github/setup/done`,
		callback_urls: [`${origin}/api/auth/callback/github`],
		setup_url: `${origin}/api/github/installed`,
		setup_on_update: true,
		public: true,
		default_permissions: {
			contents: "read",
			metadata: "read",
			emails: "read",
			checks: "write",
		},
		...(isPublic && {
			hook_attributes: { url: `${origin}/api/github/webhook` },
			default_events: ["push"],
		}),
	};
	const owner =
		organization === null
			? ""
			: `organizations/${encodeURIComponent(organization)}/`;
	const value = JSON.stringify(manifest).replaceAll('"', "&quot;");

	return `<!doctype html>
<meta charset="utf-8">
<title>Connect GitHub</title>
<form method="post" action="https://github.com/${owner}settings/apps/new?state=${state}">
<input type="hidden" name="manifest" value="${value}">
<noscript><button>Create the GitHub App</button></noscript>
</form>
<script>document.forms[0].submit()</script>`;
};
