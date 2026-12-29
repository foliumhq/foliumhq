import * as AWS from "@alchemy.run/aws";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Planetscale from "@alchemy.run/planetscale";
import * as ec2 from "@distilled.cloud/aws/ec2";
import * as Alchemy from "alchemy";
import { Effect, Layer } from "effect";

const UBUNTU_24_04 = "ami-0bc61800db4b2b4d5";
const DISK_IN_GB = 40;

const FinishServer = Alchemy.Action(
	"FinishServer",
	Effect.fnUntraced(function* (server: {
		readonly instanceId: string;
		readonly allocationId: string;
	}) {
		yield* ec2.associateAddress({
			InstanceId: server.instanceId,
			AllocationId: server.allocationId,
		});
		const { Volumes = [] } = yield* ec2.describeVolumes({
			Filters: [
				{ Name: "attachment.instance-id", Values: [server.instanceId] },
			],
		});
		yield* Effect.forEach(
			Volumes.filter(({ Size = 0 }) => Size < DISK_IN_GB),
			({ VolumeId = "" }) => ec2.modifyVolume({ VolumeId, Size: DISK_IN_GB }),
		);
	}),
);

export default Alchemy.Stack(
	"Folium",
	{
		providers: AWS.providers().pipe(
			Layer.provideMerge(Cloudflare.providers()),
			Layer.provideMerge(Planetscale.providers()),
		),
		state: AWS.state(),
	},
	Effect.gen(function* () {
		const vpc = AWS.EC2.Vpc.lookup({ isDefault: true });
		const web = { ipProtocol: "tcp", cidrIpv4: "0.0.0.0/0" };
		const firewall = yield* AWS.EC2.SecurityGroup("Firewall", {
			vpcId: vpc.vpcId,
			description: "Folium: web traffic only",
			ingress: [
				{ ...web, fromPort: 80, toPort: 80 },
				{ ...web, fromPort: 443, toPort: 443 },
				{ ...web, ipProtocol: "udp", fromPort: 443, toPort: 443 },
			],
		});

		const role = yield* AWS.IAM.Role("ServerRole", {
			assumeRolePolicyDocument: {
				Version: "2012-10-17",
				Statement: [
					{
						Effect: "Allow",
						Principal: { Service: "ec2.amazonaws.com" },
						Action: ["sts:AssumeRole"],
					},
				],
			},
			managedPolicyArns: [
				"arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore",
			],
		});
		const profile = yield* AWS.IAM.InstanceProfile("ServerProfile", {
			roleName: role.roleName,
		});

		const server = yield* AWS.EC2.Instance("Server", {
			imageId: UBUNTU_24_04,
			instanceType: "t3a.medium",
			availabilityZone: "us-east-1a",
			securityGroupIds: [firewall.groupId],
			instanceProfileName: profile.instanceProfileName,
			metadataOptions: { httpTokens: "required", httpPutResponseHopLimit: 1 },
			tags: { Name: "folium" },
		});
		const address = yield* AWS.EC2.EIP("Address");
		yield* FinishServer({
			instanceId: server.instanceId,
			allocationId: address.allocationId,
		});

		const database = yield* Planetscale.PostgresDatabase("Database", {
			name: "folium",
			region: { slug: "us-east" },
			clusterSize: "PS_10",
			arch: "arm",
			majorVersion: "18",
			replicas: 0,
			deletionProtection: true,
		});
		const databaseUser = yield* Planetscale.PostgresRole("DatabaseUser", {
			database,
			inheritedRoles: ["postgres"],
		});

		const zone = Cloudflare.Zone.Zone.lookup({ name: "foliumhq.com" });
		yield* Cloudflare.DNS.Record("Domain", {
			zoneId: zone.zoneId,
			type: "A",
			name: "app.foliumhq.com",
			content: address.publicIp,
		});

		return {
			instanceId: server.instanceId,
			address: address.publicIp,
			databaseUrl: databaseUser.connectionUrl,
		};
	}),
);
