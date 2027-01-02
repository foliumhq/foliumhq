import { Tab as FumadocsTab } from "fumadocs-ui/components/tabs";
import type { ComponentProps } from "react";

export type TabProps = ComponentProps<typeof FumadocsTab>;

export function Tab(props: TabProps) {
	return <FumadocsTab keepMounted {...props} />;
}
