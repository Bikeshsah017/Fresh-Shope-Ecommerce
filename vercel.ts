// One public Render origin for the HTTP proxy and direct Socket.IO connections.
const backend = process.env.VITE_SOCKET_URL;
if (!backend || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(backend)) {
  throw Error(
    "Set VITE_SOCKET_URL to the Render HTTPS origin without a trailing slash.",
  );
}
if (
  process.env.VITE_API_URL ||
  process.env.VITE_STOREFRONT_URL ||
  process.env.VITE_ADMIN_URL
) {
  throw Error(
    "Remove VITE_API_URL, VITE_STOREFRONT_URL and VITE_ADMIN_URL to use the same-origin proxy.",
  );
}

export const config = {
  framework: null,
  installCommand: "npm ci --include=dev",
  buildCommand: "npm run build:vercel",
  outputDirectory: "frontend/dist",
  headers: [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Content-Security-Policy",
          value:
            "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
        },
      ],
    },
  ],
  redirects: [
    { source: "/admin", destination: "/staff/admin", permanent: false },
    { source: "/dashboard", destination: "/staff/dashboard", permanent: false },
  ],
  rewrites: [
    { source: "/api/:path*", destination: backend + "/api/:path*" },
    { source: "/staff/:path*", destination: "/staff/index.html" },
    { source: "/(.*)", destination: "/index.html" },
  ],
};
