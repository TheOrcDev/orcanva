import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { after } from "next/server";

import { touchApiToken } from "@/lib/db/queries/api-tokens";
import { authenticateApiToken } from "@/lib/mcp/auth";
import { consumeTokenBudget } from "@/lib/mcp/rate-limit";
import { runAsMcpActor } from "@/mcp/context";
import { createServer } from "@/mcp/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Origin": "*",
};

const withCors = (response: Response): Response => {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
};

const json = (body: unknown, status: number): Response =>
  withCors(Response.json(body, { status }));

const handle = async (request: Request): Promise<Response> => {
  const viewer = await authenticateApiToken(request);
  if (!viewer) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!consumeTokenBudget(viewer.tokenId)) {
    return json({ error: "Too many requests" }, 429);
  }
  after(() => touchApiToken(viewer.tokenId).catch(() => null));

  return await runAsMcpActor(
    { allowLocalFiles: false, id: viewer.id, name: viewer.name },
    async () => {
      const server = createServer();
      const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
        sessionIdGenerator: undefined,
      });
      await server.connect(transport);
      return withCors(await transport.handleRequest(request));
    }
  );
};

export const GET = handle;
export const POST = handle;
export const DELETE = handle;

export const OPTIONS = (): Response =>
  new Response(null, { headers: CORS_HEADERS, status: 204 });
