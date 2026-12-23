import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Claude can't watch videos, so AI Verdicts cut them into frames with ffmpeg (ADR 0013).
  // It is started as a program, never imported, so it has to be listed here to be deployed.
  outputFileTracingIncludes: {
    "/host/competitions/**": [
      "./node_modules/@ffmpeg-installer/*/ffmpeg",
      "./node_modules/@ffmpeg-installer/*/ffmpeg.exe",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
