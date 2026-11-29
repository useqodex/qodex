import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

const server = new McpServer({ name: "qodex", version: "0.1.0" });

server.registerTool("qodex_ping", { description: "Ping Qodex MCP server", inputSchema: {} }, async () => {
  return { content: [{ type: "text", text: "pong" }] } as any;
});

const transport = new StdioServerTransport();
await server.connect(transport);
