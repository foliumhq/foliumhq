"use client";

import { RootProvider } from "fumadocs-ui/provider/next";
import type { ReactNode } from "react";
import { Search } from "./search";

export type ProviderProps = {
	children: ReactNode;
};

export function Provider({ children }: ProviderProps) {
	return (
		<RootProvider theme={{ enabled: false }} search={{ SearchDialog: Search }}>
			{children}
		</RootProvider>
	);
}
