import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { TOOL_DEFINITIONS } from "./types.js";

const server = new McpServer({ name: "qodex", version: "0.1.0" });

for (const tool of TOOL_DEFINITIONS) {
  server.registerTool(
    tool.name,
    { description: tool.description },
    async () => ({
      content: [{ type: "text", text: JSON.stringify({ success: false, error: "not implemented" }) }],
      isError: true,
    } as any),
  );
}

const transport = new StdioServerTransport();
await server.connect(transport);
