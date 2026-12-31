import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServer } from "@/mcp/tools";

vi.mock("server-only", () => ({}));

const { readDesign, duplicateDesign } = vi.hoisted(() => ({
  duplicateDesign: vi.fn(),
  readDesign: vi.fn(),
}));
vi.mock("@/mcp/store", () => ({
  designUrl: (id: string) => `https://example.com/design/${id}`,
  duplicateDesign,
  readDesign,
}));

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
  beforeEach(() => {
    readDesign.mockReset();
    duplicateDesign.mockReset();
  });

  it("returns the usual full description when the copy is readable", async () => {
    const tool = registeredTools(createServer()).duplicate_design;
    const row = { height: 600, id: "copy", name: "Copy", width: 800 };
    readDesign
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ pages: [], row });
    duplicateDesign.mockResolvedValueOnce({ id: row.id });
    const result = await tool?.handler?.({ design_id: "source" });
    expect(JSON.parse(result?.content[0]?.text ?? "null")).toEqual({
      ...row,
      pages: [],
      url: "https://example.com/design/copy",
    });
  });

  it("never attempts to duplicate an unreadable source", async () => {
    const tool = registeredTools(createServer()).duplicate_design;
    readDesign.mockRejectedValueOnce(new Error("Unreadable source"));
    const result = await tool?.handler?.({ design_id: "source" });
    expect(result?.isError).toBe(true);
    expect(duplicateDesign).not.toHaveBeenCalled();
  });

  it("returns the committed copy's identity even when its format is too new to describe", async () => {
    const tool = registeredTools(createServer()).duplicate_design;
    readDesign
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("Newer document version"));
    duplicateDesign.mockResolvedValueOnce({ id: "copy" });
    const result = await tool?.handler?.({ design_id: "source" });
    expect(result?.isError).not.toBe(true);
    expect(JSON.parse(result?.content[0]?.text ?? "null")).toMatchObject({
      id: "copy",
      url: "https://example.com/design/copy",
    });
    expect(duplicateDesign).toHaveBeenCalledTimes(1);
  });

  it("reports a failed copy as an error when the write did not commit", async () => {
    const tool = registeredTools(createServer()).duplicate_design;
    readDesign.mockResolvedValueOnce({});
    duplicateDesign.mockRejectedValueOnce(new Error("Copy refused"));
    const result = await tool?.handler?.({ design_id: "source" });
    expect(result?.isError).toBe(true);
    expect(result?.content[0]?.text).toBe("Copy refused");
  });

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
