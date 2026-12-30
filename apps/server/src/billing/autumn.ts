import { PlanId } from "@foliumhq/api/plan";
import { Live } from "@foliumhq/live/live";
import {
	Context,
	DateTime,
	Effect,
	Layer,
	Option,
	RcMap,
	Redacted,
	Schema,
	Semaphore,
} from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ServerConfig } from "../config";
import { noneIfMissing } from "../github/github-client";
import { saveOrganizationPlan } from "./save-organization-plan";

const Subscription = Schema.Struct({
	plan_id: PlanId,
	status: Schema.Literals(["active", "scheduled"]),
	expires_at: Schema.NullOr(Schema.Finite),
});

const Customer = Schema.Struct({
	subscriptions: Schema.Array(Subscription),
	balances: Schema.Struct({
		servers: Schema.Struct({ granted: Schema.Int }),
	}),
});

type Payer = {
	readonly organizationId: string;
	readonly name: string;
	readonly email: string;
};

const make = Effect.gen(function* () {
	const http = yield* HttpClient.HttpClient;
	const live = yield* Live;
	const mac = yield* Mac.Mac;
	const { autumn, publicUrl } = yield* ServerConfig;

	const getReturnUrl = (organizationId: string) =>
		`${publicUrl.origin}/api/billing/return/${organizationId}`;

	const send = Effect.fnUntraced(function* <A>(
		path: string,
		body: Readonly<Record<string, string | boolean>>,
		schema: Schema.Codec<A, unknown>,
	) {
		const { secretKey } = yield* Effect.fromOption(autumn);
		return yield* HttpClientRequest.post(
			`https://api.useautumn.com/v1/${path}`,
		).pipe(
			HttpClientRequest.setHeader("x-api-version", "2.8.0"),
			HttpClientRequest.bearerToken(secretKey),
			HttpClientRequest.bodyJsonUnsafe(body),
			http.execute,
			Effect.flatMap(HttpClientResponse.filterStatusOk),
			Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
			Effect.scoped,
			Effect.timeout("15 seconds"),
		);
	});

	const saveCustomer = ({ organizationId, name, email }: Payer) =>
		send(
			"customers.get_or_create",
			{ customer_id: organizationId, name, email },
			Schema.Struct({}),
		);

	const changePlan = Effect.fn("Autumn.changePlan")(function* (
		payer: Payer,
		plan: PlanId,
	) {
		const { organizationId } = payer;
		yield* saveCustomer(payer);
		const { payment_url: url } = yield* send(
			"billing.attach",
			{
				customer_id: organizationId,
				plan_id: plan,
				redirect_mode: "always",
				success_url: getReturnUrl(organizationId),
			},
			Schema.Struct({ payment_url: Schema.NullOr(Schema.String) }),
		);
		return { url };
	});

	const locks = yield* RcMap.make({
		lookup: (_organizationId: string) => Semaphore.make(1),
	});

	const refreshPlan = Effect.fn("Autumn.refreshPlan")(
		function* (organizationId: string) {
			const { subscriptions, balances } = yield* send(
				"customers.get",
				{ customer_id: organizationId },
				Customer,
			);
			const { plan_id: plan, expires_at: endsAt } = yield* Effect.fromOption(
				Option.fromUndefinedOr(
					subscriptions.find(({ status }) => status === "active"),
				),
			);
			const { plan_id: nextPlan } = subscriptions.find(
				({ status }) => status === "scheduled",
			) ?? { plan_id: "free" as const };
			yield* live.mutation(
				saveOrganizationPlan({
					organizationId,
					plan,
					serverLimit: balances.servers.granted,
					nextPlan: endsAt === null ? null : nextPlan,
					nextPlanAt:
						endsAt === null
							? null
							: DateTime.toDateUtc(DateTime.makeUnsafe(endsAt)),
				}),
			);
		},
		(refresh, organizationId) =>
			RcMap.get(locks, organizationId).pipe(
				Effect.flatMap((lock) => lock.withPermit(refresh)),
				Effect.scoped,
			),
	);

	const keepPlan = Effect.fn("Autumn.keepPlan")(function* (
		organizationId: string,
		plan: PlanId,
	) {
		yield* send(
			"billing.update",
			{
				customer_id: organizationId,
				plan_id: plan,
				cancel_action: "uncancel",
			},
			Schema.Struct({}),
		);
		yield* refreshPlan(organizationId);
	});

	const openPortal = Effect.fn("Autumn.openPortal")(function* (payer: Payer) {
		const { organizationId } = payer;
		yield* saveCustomer(payer);
		return yield* send(
			"billing.open_customer_portal",
			{
				customer_id: organizationId,
				return_url: getReturnUrl(organizationId),
			},
			Schema.Struct({ url: Schema.String }),
		);
	});

	const deleteCustomer = (organizationId: string) =>
		send(
			"customers.delete",
			{ customer_id: organizationId, delete_in_stripe: true },
			Schema.Struct({}),
		).pipe(noneIfMissing);

	const isFromAutumn = Effect.fn("Autumn.isFromAutumn")(
		function* (
			body: string,
			{
				"svix-id": id = "",
				"svix-timestamp": timestamp = "",
				"svix-signature": signatures = "",
			}: Readonly<Record<string, string | undefined>>,
		) {
			const { webhookSecret } = yield* Effect.fromOption(autumn);
			const secret = Redacted.value(webhookSecret).replace("whsec_", "");
			const key = yield* Mac.key(Mac.hmacSha256, Buffer.from(secret, "base64"));
			const signed = Buffer.from(`${id}.${timestamp}.${body}`);
			const checks = yield* Effect.forEach(signatures.split(" "), (signature) =>
				mac.verify(
					key,
					Buffer.from(signature.replace("v1,", ""), "base64"),
					signed,
				),
			);
			return checks.includes(true);
		},
		Effect.orElseSucceed(() => false),
	);

	return {
		changePlan,
		keepPlan,
		openPortal,
		refreshPlan,
		deleteCustomer,
		isFromAutumn,
	};
});

export class Autumn extends Context.Service<
	Autumn,
	Effect.Success<typeof make>
>()("server/billing/Autumn") {
	static readonly layer = Layer.effect(Autumn, make).pipe(
		Layer.provide(Mac.layerWebCrypto),
		Layer.provide(SecureRandom.layerWebCrypto),
	);
}
