import * as lightsail from "@distilled.cloud/aws/lightsail";
import { signText } from "@foliumhq/api/relay-keys";
import * as Alchemy from "alchemy";
import { Effect, Redacted, Schedule, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

const publicPorts: ReadonlyArray<lightsail.PortInfo> = [
	{ protocol: "tcp", fromPort: 80, toPort: 80 },
	{ protocol: "tcp", fromPort: 443, toPort: 443 },
	{ protocol: "tcp", fromPort: 20_000, toPort: 29_999 },
	{ protocol: "udp", fromPort: 20_000, toPort: 29_999 },
];

const getStartScript = (image: string, secret: Redacted.Redacted) => `#!/bin/sh
set -e
fallocate -l 1G /swap && chmod 600 /swap && mkswap /swap && swapon /swap
echo '/swap none swap sw 0 0' >> /etc/fstab
echo 'net.ipv4.tcp_mem = 16384 32768 65536' > /etc/sysctl.d/99-relay.conf && sysctl --system
apt-get update && apt-get install -y docker.io
docker run -d --name folium-relay --restart unless-stopped --network host \\
  --log-opt max-size=10m --log-opt max-file=3 \\
  -v folium-relay:/relay/data -e MONTHLY_GB=100 \\
  -e RELAY_SECRET=${Redacted.value(secret)} ${image}
`;

const findInstance = (region: string, instanceName: string) =>
	lightsail.getInstance({ region, instanceName }).pipe(
		Effect.map(({ instance }) => instance),
		Effect.catchTag("NotFoundException", () => Effect.undefined),
	);

const findStaticIp = (region: string, staticIpName: string) =>
	lightsail.getStaticIp({ region, staticIpName }).pipe(
		Effect.map(({ staticIp }) => staticIp),
		Effect.catchTag("NotFoundException", () => Effect.undefined),
	);

const Health = Schema.Struct({ version: Schema.String });

const waitUntilServing = Effect.fnUntraced(function* (
	address: string,
	version: string,
) {
	const http = yield* HttpClient.HttpClient;
	yield* http.get(`http://${address}/.well-known/folium-relay`).pipe(
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.flatMap(HttpClientResponse.schemaBodyJson(Health)),
		Effect.timeout("5 seconds"),
		Effect.repeat({
			until: (health) => health.version === version,
			schedule: Schedule.spaced("5 seconds"),
		}),
		Effect.retry({ schedule: Schedule.spaced("5 seconds") }),
		Effect.timeout("10 minutes"),
	);
});

const deleteOthers = Effect.fnUntraced(function* (
	region: string,
	name: string,
	current: string,
) {
	const { instances = [] } = yield* lightsail.getInstances({ region });
	const others = instances.filter(
		(instance) =>
			instance.name !== current &&
			instance.tags?.some(({ key }) => key === name),
	);
	yield* Effect.forEach(others, ({ name: instanceName = "" }) =>
		lightsail.deleteInstance({ region, instanceName }),
	);
});

const runRelay = Effect.fnUntraced(function* ({
	name,
	region,
	bundleId,
	version,
	image,
	secret,
}: {
	readonly name: string;
	readonly region: string;
	readonly bundleId: string;
	readonly version: string;
	readonly image: string;
	readonly secret: Redacted.Redacted;
}) {
	const fingerprint = yield* signText(secret, name);
	const instanceName = `${name}-${version}-${fingerprint.slice(0, 8)}`;
	if ((yield* findInstance(region, instanceName)) === undefined) {
		yield* lightsail.createInstances({
			region,
			instanceNames: [instanceName],
			availabilityZone: `${region}a`,
			blueprintId: "ubuntu_24_04",
			bundleId,
			ipAddressType: "ipv4",
			tags: [{ key: name }],
			userData: getStartScript(`${image}:${version}`, secret),
		});
	}
	const instance = yield* findInstance(region, instanceName).pipe(
		Effect.repeat({
			until: (found) => found?.state?.name === "running",
			schedule: Schedule.spaced("5 seconds"),
		}),
		Effect.timeout("5 minutes"),
	);
	yield* lightsail.putInstancePublicPorts({
		region,
		instanceName,
		portInfos: [...publicPorts],
	});
	yield* waitUntilServing(instance?.publicIpAddress ?? "", version);

	if ((yield* findStaticIp(region, name)) === undefined) {
		yield* lightsail.allocateStaticIp({ region, staticIpName: name });
	}
	const { ipAddress: address = "", attachedTo } =
		(yield* findStaticIp(region, name)) ?? {};
	if (attachedTo !== instanceName) {
		yield* lightsail.attachStaticIp({
			region,
			staticIpName: name,
			instanceName,
		});
	}
	yield* findStaticIp(region, name).pipe(
		Effect.repeat({
			until: (found) => found?.attachedTo === instanceName,
			schedule: Schedule.spaced("2 seconds"),
		}),
		Effect.timeout("2 minutes"),
	);
	yield* waitUntilServing(address, version);
	yield* deleteOthers(region, name, instanceName);
	return { address };
});

export const RelayServer = Alchemy.Action("RelayServer", runRelay);
