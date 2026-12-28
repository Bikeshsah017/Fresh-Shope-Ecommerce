export default {
  content: [
    "./index.html",
    "./src/**/*.{ts,tsx}",
    "../frontend/src/**/*.{ts,tsx}",
  ],
  theme: { extend: { colors: { market: "#166534" } } },
  corePlugins: { preflight: false },
};
