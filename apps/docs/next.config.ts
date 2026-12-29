import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

const config: NextConfig = {
	output: "export",
	distDir: "dist",
	reactStrictMode: true,
};

export default createMDX()(config);
