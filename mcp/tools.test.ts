import { describe, expect, it, vi } from "vitest";

import { createServer } from "@/mcp/tools";

vi.mock("server-only", () => ({}));

interface RegisteredTool {
  description?: string;
  handler?: (args: Record<string, unknown>) => Promise<{
    content: { text?: string }[];
    isError?: boolean;
  }>;
  inputSchema?: { shape?: Record<string, unknown> };
}

const registeredTools = (
  server: ReturnType<typeof createServer>
): Record<string, RegisteredTool> =>
  (
    server as unknown as {
      _registeredTools: Record<string, RegisteredTool>;
    }
  )._registeredTools;

describe("MCP tools", () => {
  it("registers delete_design on the shared server (stdio and hosted)", () => {
    const tools = registeredTools(createServer());
    expect(tools.delete_design).toBeDefined();
    expect(tools.delete_design?.description ?? "").toMatch(/confirm: true/u);
    expect(tools.delete_design?.inputSchema?.shape).toHaveProperty("confirm");
    expect(tools.delete_design?.inputSchema?.shape).toHaveProperty("design_id");
  });

  it("refuses delete_design unless confirm is true", async () => {
    const tool = registeredTools(createServer()).delete_design;
    const result = await tool?.handler?.({
      confirm: false,
      design_id: "8f1c0e1e-6c5d-4c71-9f7b-0b5a3a1d2e01",
    });
    expect(result?.isError).toBe(true);
    expect(result?.content[0]?.text ?? "").toMatch(/confirm: true/u);
  });
});
