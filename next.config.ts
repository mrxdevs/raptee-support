import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  experimental: { useTypeScriptCli: false, cpus: 2 },
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'self' " +
              (process.env.WIDGET_PARENT_ORIGIN || ""),
          },
        ],
      },
    ];
  },
};
export default config;
