// Qodex MCP Server - STDIO transport implementation

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { handlers } from "./handlers.js";
import { toolDefinitions } from "./types.js";

interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: readonly string[];
  enum?: readonly unknown[];
  default?: unknown;
  description?: string;
}

interface BaseHandlerInput {
  rootPath: string;
  [key: string]: unknown;
}

function jsonSchemaToZodShape(schema: JsonSchema): z.ZodRawShape {
  const shape: z.ZodRawShape = {};
  const requiredFields = new Set(schema.required || []);

  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      let zodType = jsonSchemaToZod(value);

      // Apply description if present
      if (value.description) {
        zodType = zodType.describe(value.description);
      }

      // Apply default if present
      if (value.default !== undefined) {
        zodType = zodType.default(value.default);
      }

      // Apply enum if present
      if (value.enum && value.enum.length > 0) {
        if (value.type === "string") {
          zodType = z.enum(value.enum as [string, ...string[]]);
        } else if (value.type === "number") {
          // z.enum only supports strings, use union of literals for numbers
          const literalValues = value.enum as number[];
          const literals: z.ZodLiteral<number>[] = literalValues.map((v) => z.literal(v));
          zodType = literals[0] as z.ZodLiteral<number>;
          if (literals.length > 1) {
            zodType = z.union([
              literals[0] as z.ZodLiteral<number>,
              literals[1] as z.ZodLiteral<number>,
              ...literals.slice(2),
            ]);
          }
        } else {
          // Mixed types - fallback to union
          const enumValues = value.enum as unknown[];
          const literals: (z.ZodLiteral<string> | z.ZodLiteral<number>)[] = enumValues.map((v) =>
            typeof v === "string" ? z.literal(v) : z.literal(v as number),
          );
          zodType = literals[0] as z.ZodLiteral<string> | z.ZodLiteral<number>;
          if (literals.length > 1) {
            zodType = z.union([
              literals[0] as z.ZodLiteral<string> | z.ZodLiteral<number>,
              literals[1] as z.ZodLiteral<string> | z.ZodLiteral<number>,
              ...literals.slice(2),
            ]);
          }
        }
      }

      // Handle optional fields - if not in required, make optional
      if (!requiredFields.has(key)) {
        zodType = zodType.optional();
      }

      Object.defineProperty(shape, key, {
        value: zodType,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return shape;
}

function jsonSchemaToZod(schema: JsonSchema): z.ZodTypeAny {
  switch (schema.type) {
    case "string":
      return z.string();
    case "number":
      return z.number();
    case "boolean":
      return z.boolean();
    case "array":
      return z.array(jsonSchemaToZod(schema.items || {}));
    case "object":
      return z.object(jsonSchemaToZodShape(schema)).passthrough();
    default:
      return z.unknown();
  }
}

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "qodex",
    version: "0.1.0",
  });

  for (const toolDef of toolDefinitions) {
    const shape = jsonSchemaToZodShape(toolDef.inputSchema);
    server.tool(toolDef.name, toolDef.description, shape, async (args: unknown) => {
      const handler = handlers[toolDef.name as keyof typeof handlers];
      if (!handler) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                success: false,
                error: `No handler for tool: ${toolDef.name}`,
              }),
            },
          ],
        };
      }

      try {
        const result = await handler(args as BaseHandlerInput);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                success: false,
                error: error instanceof Error ? error.message : String(error),
              }),
            },
          ],
        };
      }
    });
  }

  return server;
}

export async function startServer(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
