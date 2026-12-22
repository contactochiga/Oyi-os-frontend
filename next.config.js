/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",

  reactStrictMode: true,

  // Make the default fixed at build time; an ordinary export may not acquire
  // the native canary bridge by changing a browser runtime environment value.
  env: {
    NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT: process.env.NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT === "true" ? "true" : "false",
  },

  images: {
    unoptimized: true,
  },

  typescript: {
    tsconfigPath: "./tsconfig.next.json",
  },
};

module.exports = nextConfig;
