import { DatabaseEngine, DeletedService } from "@foliumhq/api/project";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { Autocomplete } from "effect/ui/kit";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide";
import { getReposError } from "#repos/queries/get-repos-error";
import { SearchRepos } from "#repos/queries/search-repos";
import { WatchDeletedServices } from "../../queries/watch-deleted-services";
import { CliRow } from "../canvas/cli-row";
import { DeletedServices } from "../canvas/deleted-services";
import { AddKind, AddPick, getAddOptions } from "./get-add-options";

const InputRef = Html.ref("AddBar", "input");

const AddBarMessage = UiSchema.TaggedEnum({
	RequestedOpen: {},
	RequestedClose: {},
	UpdatedText: { text: Schema.String },
	ClickedBack: {},
	PickedOption: { pick: AddPick },
	ClickedRestore: { serviceId: Schema.String },
	ClickedPurge: { service: DeletedService },
});

const AddBarEvents = UiSchema.TaggedEnum({
	PickedRepo: { repo: Schema.String },
	PickedDatabase: { engine: DatabaseEngine },
	PickedImage: { image: Schema.String },
	RequestedRestore: { serviceId: Schema.String },
	RequestedPurge: { service: DeletedService },
});

const kindLabels: Record<AddKind, string> = {
	repo: "Repo",
	database: "Database",
	image: "Docker image",
};

const placeholders: Record<AddKind, string> = {
	repo: "Find a repo",
	database: "Find a database",
	image: "Paste an image, like nginx",
};

const closed = { isOpen: false, kind: null, text: "" };

const AddBarNoDeps = Html.component({
	name: "AddBar",
	props: Schema.Struct({ projectId: Schema.String }),
	model: Schema.Struct({
		isOpen: Schema.Boolean,
		kind: Schema.NullOr(AddKind),
		text: Schema.String,
	}),
	message: AddBarMessage,
	events: AddBarEvents,
	queries: {
		repos: {
			query: SearchRepos,
			debounce: "200 millis",
			args: ({ model }) =>
				model.isOpen && (model.kind === null || model.kind === "repo")
					? { search: model.text.trim() }
					: undefined,
		},
		deleted: {
			query: WatchDeletedServices,
			args: ({ model, props }) =>
				model.isOpen ? { projectId: props.projectId } : undefined,
		},
	},
}).make({
	init: () => closed,
	update: ($, message) => {
		const close = () =>
			$.evolve(closed).run(
				HtmlCommand.Blur.make({ ref: InputRef }).pipe(Command.asNoop),
			);

		return AddBarMessage.match(message, {
			RequestedOpen: () => $.evolve({ isOpen: true }),
			RequestedClose: () => $.evolve(closed),
			UpdatedText: ({ text }) => $.evolve({ text }),
			ClickedBack: () => $.evolve({ ...closed, isOpen: true }),
			PickedOption: ({ pick }) =>
				AddPick.match(pick, {
					Kind: ({ kind }) => $.evolve({ kind, text: "" }),
					Repo: ({ repo }) => close().emit(AddBarEvents.PickedRepo({ repo })),
					Database: ({ engine }) =>
						close().emit(AddBarEvents.PickedDatabase({ engine })),
					Image: ({ image }) =>
						close().emit(AddBarEvents.PickedImage({ image })),
				}),
			ClickedRestore: ({ serviceId }) =>
				close().emit(AddBarEvents.RequestedRestore({ serviceId })),
			ClickedPurge: ({ service }) =>
				close().emit(AddBarEvents.RequestedPurge({ service })),
		});
	},
	subscriptions: ({ model }) => [
		model.isOpen &&
			model.kind !== null &&
			model.text === "" &&
			HtmlSubscription.shortcuts([
				{
					key: "Backspace",
					whileTyping: true,
					message: AddBarMessage.ClickedBack(),
				},
			]),
	],
	view: (h, { isOpen, kind, text }) => {
		const { repos, deleted } = h.queries;
		const found = AsyncResult.isSuccess(repos)
			? repos.value
			: { repos: [], connectUrl: null };
		const options = getAddOptions(kind, text, found.repos, repos.waiting);
		const deletedServices =
			AsyncResult.isSuccess(deleted) && kind === null && text === ""
				? deleted.value
				: [];
		const reposError = kind === "repo" ? getReposError(repos) : null;
		const isLoading = kind === "repo" && AsyncResult.isInitial(repos);
		const isUnmatched =
			options.length === 0 && text.trim() !== "" && !repos.waiting;
		const notice = reposError ?? (isUnmatched ? "Nothing matches." : null);
		const hasPopup =
			kind === "repo" ||
			options.length > 0 ||
			deletedServices.length > 0 ||
			notice !== null;
		const placeholder =
			kind === null ? "Add a service or paste an image" : placeholders[kind];

		return h.div.class("add-bar", isOpen && hasPopup && "opened").children(
			Autocomplete(h, {
				key: "add",
				props: {
					open: isOpen,
					value: text,
					items: options.map(({ id }) => ({ value: id, label: id })),
					filter: "none",
					autoHighlight: "always",
					openOnInputClick: true,
					side: "top",
					collisionAvoidance: { side: "none" },
				},
				onEmit: {
					RequestedOpen: () => AddBarMessage.RequestedOpen(),
					RequestedClose: ({ reason }) =>
						reason === "item-press" || reason === "none"
							? undefined
							: AddBarMessage.RequestedClose(),
					Updated: ({ value, reason }) => {
						if (reason !== "item-press") {
							return AddBarMessage.UpdatedText({ text: value });
						}
						const option = options.find(({ id }) => id === value);
						return option && AddBarMessage.PickedOption(option);
					},
					Highlighted: () => undefined,
					Settled: () => undefined,
				},
				view: (autocomplete) =>
					h.div.class("contents").children(
						autocomplete.inputGroup(h.div.class("add-field")).children(
							kind === null
								? Icon(h, { icon: Search })
								: Button(h, {
										variant: "ghost",
										size: "none",
										class: "add-kind",
										onPress: AddBarMessage.ClickedBack(),
									})
										.attr("aria-label", `Back from ${kindLabels[kind]}`)
										.on("mousedown", () => undefined, {
											preventDefault: "always",
										})
										.children(Icon(h, { icon: ChevronLeft }), kindLabels[kind]),
							autocomplete.input(
								h.input
									.ref(InputRef)
									.attrs({ "aria-label": placeholder, placeholder }),
							),
						),
						autocomplete.positioner(h.div.class("add-positioner")).children(
							autocomplete.popup(h.div.class("add-popup")).children(
								DeletedServices(h, {
									services: deletedServices,
									onPressRestore: (serviceId) =>
										AddBarMessage.ClickedRestore({ serviceId }),
									onPressPurge: (service) =>
										AddBarMessage.ClickedPurge({ service }),
								}),
								isLoading &&
									h.div
										.key("loading")
										.class("palette-rows")
										.attr("aria-busy", "true")
										.children(
											["58%", "44%", "52%", "38%"].map((width) =>
												h.div
													.key(width)
													.class("palette-row loading")
													.style({ "--width": width }),
											),
										),
								notice !== null &&
									h.p
										.key("notice")
										.class("palette-empty")
										.attr("role", "status")
										.children(notice),
								autocomplete
									.list(h.div.key("options").class("palette-rows"))
									.attr("aria-label", "Things you can add")
									.children(
										options.map(({ id, label, icon, pick }) =>
											autocomplete
												.item({
													element: h.div.class("palette-row"),
													value: id,
												})
												.children(
													Icon(h, { icon }),
													h.span.class("truncate").children(label),
													pick._tag === "Kind" &&
														Icon(h, {
															icon: ChevronRight,
															class: "add-next",
														}),
												),
										),
									),
								kind === "repo" &&
									h.div
										.key("actions")
										.class("add-actions")
										.children(
											found.connectUrl !== null &&
												h.a
													.class("palette-row")
													.attrs({ href: found.connectUrl, rel: "external" })
													.children(
														Icon(h, { icon: Plus }),
														"Add repos from GitHub",
													),
											CliRow(h, {
												key: "cli",
												props: { projectId: h.props.projectId },
											}),
										),
							),
						),
					),
			}),
		);
	},
});

export const AddBar = AddBarNoDeps.pipe(
	Component.provide(Layer.merge(SearchRepos.layer, WatchDeletedServices.layer)),
);
