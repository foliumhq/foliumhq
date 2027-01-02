import { expect, test } from "bun:test";
import { chooseSuggestions } from "./choose-suggestions";
import { scanText } from "./scan-text";

const suggest = (files: Record<string, string>, directory = "") =>
	chooseSuggestions(
		Object.entries(files).map(([path, text]) =>
			scanText(path, text, directory),
		),
		directory,
	).map(({ name }) => name);

test("names are found in every language's way of reading them", () => {
	const reads = {
		"main.go": 'os.Getenv("DB_URL"); os.LookupEnv("NATS_URL")',
		"conf.go": 'Token string `env:"API_TOKEN,required"`',
		"main.rs": 'std::env::var("JWT_SECRET")?;',
		"app.py": 'os.environ["SECRET_KEY"]\nos.environ.get("REDIS_URL", "")',
		"settings.py": "class Settings(BaseSettings):\n    SMTP_HOST: str",
		"app.rb": 'ENV.fetch("RAILS_MASTER_KEY") { ENV["S3_BUCKET"] }',
		"mail.php": "'key' => env('MAIL_KEY'),",
		"runtime.exs": 'get_var_from_path_or_env(config_dir, "TOTP_KEY")',
		"a.ts": 'process.env.STRIPE_KEY; Deno.env.get("DENO_KEY")',
		"b.ts": "const {\n\tMEILI_KEY,\n\tSENTRY_DSN = '',\n} = process.env;",
	};
	expect(suggest(reads)).toEqual([
		"DB_URL",
		"NATS_URL",
		"API_TOKEN",
		"JWT_SECRET",
		"SECRET_KEY",
		"REDIS_URL",
		"SMTP_HOST",
		"RAILS_MASTER_KEY",
		"S3_BUCKET",
		"MAIL_KEY",
		"TOTP_KEY",
		"STRIPE_KEY",
		"DENO_KEY",
		"MEILI_KEY",
		"SENTRY_DSN",
	]);
});

test("names built from a prefix are found where they're written out", () => {
	const files = {
		"config.go":
			'env := "MYAPP_" + strings.ToUpper(key)\nvalue, ok := os.LookupEnv(env)',
		"config_test.go": 't.Setenv("MYAPP_AUTH_TOKEN", "test")',
		"README.md": "Set `MYAPP_ADDRESS`, and OTHER_NAME in the client",
	};
	expect(suggest(files)).toEqual(["MYAPP_AUTH_TOKEN", "MYAPP_ADDRESS"]);
});

test("an app's own example file comes first, and tests and other apps' files don't", () => {
	const files = {
		"apps/api/src/main.ts": "process.env.LOG_LEVEL ?? process.env.NODE_ENV",
		"apps/api/src/main.test.ts": "process.env.FAKE_CLOCK",
		"apps/web/.env.example": "WEB_ONLY=1",
		"packages/db/index.ts": "process.env.DATABASE_URL",
		".env.example": "# PROXY_URL=\nAUTH_SECRET=\nPORT=3000",
	};
	expect(suggest(files, "apps/api")).toEqual([
		"AUTH_SECRET",
		"LOG_LEVEL",
		"PROXY_URL",
		"DATABASE_URL",
	]);
});

test("a service in a folder like docs or tools still counts as code", () => {
	const files = {
		"tools/api/src/config/database.config.ts": "process.env.DATABASE_HOST",
		"tools/api/scripts/seed.ts": "process.env.SEED_COUNT",
	};
	expect(suggest(files, "tools/api")).toEqual(["DATABASE_HOST"]);
	expect(suggest(files)).toEqual([]);
});
