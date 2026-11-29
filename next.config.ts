import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	async rewrites() {
	
		const backendUrl =
			process.env.NEXT_PUBLIC_API_BASE_URL_PROD ||
			"https://expense-tracker-api-1-hkrb.onrender.com";

		return [
			{
				source: "/api/:path*",
				destination: `${backendUrl}/api/:path*`,
			},
		];
	},
};

export default nextConfig;
