import redirect from "./redirect-to-gateway.sh" with { type: "text" };
import runGateway from "./run-gateway.sh" with { type: "text" };

export const gatewayImage = "edoburu/pgbouncer:v1.26.2-p0";

export const getGateway = (gatewayPassword: string, password: string) => ({
	image: gatewayImage,
	command: ["sh", "-c", runGateway],
	redirectImage: "registry.k8s.io/build-image/distroless-iptables:v0.8.7",
	redirectCommand: ["sh", "-c", redirect],
	environment: {
		POSTGRES_PASSWORD: password,
		GATEWAY_PASSWORD: gatewayPassword,
	},
});
