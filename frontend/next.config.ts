import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default (phase: string): NextConfig => ({
  // Production is a static export served by backend/Legan.Api from wwwroot.
  // `next dev` keeps the /api proxy route; scripts/build.mjs parks that route
  // while building because static export cannot contain Route Handlers.
  // trailingSlash is production-only so /api/* is not redirected in dev.
  ...(phase === PHASE_DEVELOPMENT_SERVER
    ? {}
    : { output: "export" as const, trailingSlash: true }),
});
