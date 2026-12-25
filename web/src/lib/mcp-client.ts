import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpSession {
  tools: McpToolDefinition[];
  callTool: (name: string, args: Record<string, unknown>) => Promise<{
    isError: boolean;
    text: string;
    parsed: unknown;
  }>;
  close: () => Promise<void>;
}

/**
 * Connects to the remote Twiggy MCP Server over Streamable HTTP
 * using the signed-in user's Bearer token.
 */
export async function connectToTwiggyMcp(accessToken: string): Promise<McpSession> {
  const mcpUrl = process.env.MCP_SERVER_URL || 'http://localhost:4000/mcp';

  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });

  const client = new Client(
    { name: 'twiggy-genie-web', version: '1.0.0' },
    { capabilities: {} }
  );

  await client.connect(transport);
  const listed = await client.listTools();
  const tools: McpToolDefinition[] = listed.tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: (t.inputSchema as Record<string, unknown>) || { type: 'object', properties: {} },
  }));

  return {
    tools,
    async callTool(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      const contentArr = Array.isArray(result.content) ? result.content : [];
      const text = contentArr
        .map((c: { type?: string; text?: string }) => (c.type === 'text' ? c.text ?? '' : JSON.stringify(c)))
        .join('\n');

      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Leave as plain text
      }

      return {
        isError: Boolean(result.isError),
        text,
        parsed,
      };
    },
    async close() {
      await client.close().catch(() => {});
    },
  };
}
