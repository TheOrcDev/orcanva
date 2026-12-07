import { AsyncLocalStorage } from "node:async_hooks";

export interface McpActor {
  id: string;
  name: string;
  // Local stdio may read files from disk; the hosted server may not
  allowLocalFiles: boolean;
}

const storage = new AsyncLocalStorage<McpActor>();

export const runAsMcpActor = <T>(actor: McpActor, fn: () => T): T =>
  storage.run(actor, fn);

export const mcpActor = (): McpActor | undefined => storage.getStore();

export const mcpAllowsLocalFiles = (): boolean =>
  mcpActor()?.allowLocalFiles ?? true;
