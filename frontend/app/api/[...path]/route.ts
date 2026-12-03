import type { NextRequest } from "next/server";

/**
 * Reverse proxy for the LEGAN .NET API.
 *
 * Dev-only: the browser talks only to the Next.js origin, so cookies stay
 * first-party. scripts/build.mjs parks this folder while producing the static
 * export, because `output: "export"` cannot contain Route Handlers.
 *
 * The Origin/Referer headers are rewritten to the API origin because the
 * backend's SameOrigin() guard compares them to its own Host header.
 */
const API_ORIGIN = process.env.LEGAN_API_URL ?? "http://localhost:5190";

const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const incoming = new URL(request.url);
  const target = `${API_ORIGIN}/api/${path.join("/")}${incoming.search}`;

  const headers = new Headers(request.headers);
  // Strip hop-by-hop / fetch-unsupported headers (Node's fetch rejects `expect`).
  for (const name of [
    "host",
    "connection",
    "keep-alive",
    "content-length",
    "transfer-encoding",
    "te",
    "trailer",
    "upgrade",
    "expect",
    "proxy-authenticate",
    "proxy-authorization",
  ]) {
    headers.delete(name);
  }
  headers.set("origin", API_ORIGIN);
  headers.set("referer", `${API_ORIGIN}/`);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
    });
  } catch (error) {
    const cause = (error as { cause?: { message?: string } })?.cause?.message;
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[legan proxy]", target, detail, cause);
    return Response.json(
      { error: "backend-unreachable", detail: `${detail}${cause ? ` (${cause})` : ""}` },
      { status: 502 },
    );
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  responseHeaders.delete("transfer-encoding");
  responseHeaders.delete("connection");

  const cookies = upstream.headers.getSetCookie?.() ?? [];
  if (cookies.length) {
    responseHeaders.delete("set-cookie");
    for (const cookie of cookies) responseHeaders.append("set-cookie", cookie);
  }

  if (NULL_BODY_STATUS.has(upstream.status)) {
    return new Response(null, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
  proxy as HEAD,
  proxy as OPTIONS,
};
