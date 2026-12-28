const reserved = [
	"account",
	"admin",
	"api",
	"app",
	"auth",
	"billing",
	"dashboard",
	"docs",
	"folium",
	"login",
	"mail",
	"status",
	"support",
	"www",
];

export const toSubdomain = (repo: string) => {
	const [, name = ""] = repo.split("/");
	const slug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 50)
		.replace(/^-|-$/g, "");
	return {
		subdomain: slug === "" ? "app" : slug,
		isReserved: slug === "" || reserved.includes(slug),
	};
};
