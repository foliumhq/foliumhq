#!/usr/bin/env node
import { runMain } from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Logger } from "effect";
import { Command } from "effect/cli";
import packageJson from "../package.json" with { type: "json" };
import { agent } from "./agent/agent";
import { api } from "./api/api";
import { query } from "./databases/query";
import { add } from "./deployments/add";
import { cancel } from "./deployments/cancel";
import { deploy } from "./deployments/deploy";
import { deployments } from "./deployments/deployments";
import { logs } from "./deployments/logs";
import { redeploy } from "./deployments/redeploy";
import { domains } from "./domains/domains";
import { Help } from "./help";
import { members } from "./organizations/members";
import { organizations } from "./organizations/organizations";
import { Json, Output } from "./output";
import { plan } from "./plans/plan";
import { ports } from "./ports/ports";
import { deleteCommand } from "./projects/delete";
import { list } from "./projects/list";
import { projects } from "./projects/projects";
import { restore } from "./projects/restore";
import { settings } from "./projects/settings";
import { publicAccess } from "./public/public";
import { repos } from "./repos/repos";
import { move } from "./servers/move";
import { servers } from "./servers/servers";
import { login } from "./session/login";
import { logout } from "./session/logout";
import { whoami } from "./session/whoami";
import { toFailure } from "./to-failure";
import { connect } from "./variables/connect";
import { env } from "./variables/env";

const folium = Command.make("folium").pipe(
	Command.withDescription("Deploy apps to your own servers"),
	Command.withSubcommands([
		{
			group: "Deploy",
			commands: [
				deploy,
				add,
				list,
				deployments,
				logs,
				redeploy,
				cancel,
				deleteCommand,
				restore,
			],
		},
		{
			group: "Configure",
			commands: [
				projects,
				connect,
				query,
				publicAccess,
				env,
				settings,
				domains,
				ports,
				repos,
				servers,
				move,
			],
		},
		{
			group: "Account",
			commands: [login, logout, whoami, organizations, members, plan],
		},
		{ group: "Agents", commands: [agent, api] },
	]),
	Command.withExamples([
		{ command: "folium deploy", description: "Deploy the repo you’re in" },
		{ command: "folium add postgres", description: "Add a database" },
	]),
	Command.withGlobalFlags([Json]),
);

Command.run(folium, { version: packageJson.version }).pipe(
	Effect.catch(
		Effect.fnUntraced(function* (error) {
			if (error._tag === "ShowHelp") return yield* error;
			const output = yield* Output;
			const failure = toFailure(error);
			yield* output.fail(failure);
			return yield* failure;
		}),
	),
	Effect.provide(
		Help.pipe(
			Layer.provideMerge(Output.layer),
			Layer.provideMerge(NodeServices.layer),
			Layer.merge(Layer.succeed(Logger.LogToStderr, true)),
		),
	),
	runMain,
);
