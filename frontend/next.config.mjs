/** @type {import('next').NextConfig} */
const internalApiUrl = (process.env.INTERNAL_API_URL || "http://localhost:8000").replace(/\/$/, "");

const nextConfig = {
  output: "standalone",
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "http",
        hostname: "**",
      },
      {
        protocol: "https",
        hostname: "**",
      },
    ],
    formats: ["image/webp", "image/avif"],
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${internalApiUrl}/api/:path*`,
      },
      {
        source: "/media/:path*",
        destination: `${internalApiUrl}/media/:path*`,
      },
    ];
  },
};

export default nextConfig;
