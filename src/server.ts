import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DiscordConfig } from "./config.js";
import { DiscordClient, simplifyMessage } from "./discord.js";
import { registerAdminTools } from "./admin-tools.js";

export function createServer(
  config: DiscordConfig,
  fetcher: typeof fetch = fetch,
): McpServer {
  const discord = new DiscordClient(config, fetcher);
  const server = new McpServer({ name: "discord-bot-mcp", version: "1.0.0" });

  function jsonResult(value: unknown) {
    return {
      content: [{ type: "text" as const, text: JSON.stringify(value ?? null, null, 2) }],
    };
  }

  server.registerTool(
    "discord_get_server",
    {
      description: "Get the Discord server configured for this local MCP instance.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => jsonResult(await discord.getGuild()),
  );

  server.registerTool(
    "discord_list_channels",
    {
      description: "List channels visible through this local MCP instance. A local allowlist may narrow the result.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => jsonResult(await discord.listChannels()),
  );

  server.registerTool(
    "discord_read_messages",
    {
      description: "Read recent messages from an allowed channel.",
      inputSchema: {
        channelId: z.string().min(1).describe("Discord channel ID"),
        limit: z.number().int().min(1).max(100).default(25),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ channelId, limit }) =>
      jsonResult((await discord.readMessages(channelId, limit)).map(simplifyMessage)),
  );

  server.registerTool(
    "discord_send_message",
    {
      description: "Send a Discord message or reply as the configured bot. Writes must be enabled locally.",
      inputSchema: {
        channelId: z.string().min(1).describe("Discord channel ID"),
        content: z.string().min(1).max(2_000),
        replyToMessageId: z.string().min(1).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ channelId, content, replyToMessageId }) =>
      jsonResult(simplifyMessage(await discord.sendMessage(channelId, content, replyToMessageId))),
  );

  server.registerTool(
    "discord_create_thread",
    {
      description: "Create a public thread in an allowed text channel. Writes must be enabled locally.",
      inputSchema: {
        channelId: z.string().min(1).describe("Discord parent channel ID"),
        name: z.string().min(1).max(100),
        autoArchiveMinutes: z.union([z.literal(60), z.literal(1440), z.literal(4320), z.literal(10080)]).default(1440),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ channelId, name, autoArchiveMinutes }) =>
      jsonResult(await discord.createThread(channelId, name, autoArchiveMinutes)),
  );

  server.registerTool(
    "discord_add_reaction",
    {
      description: "Add a reaction as the configured bot. Writes must be enabled locally.",
      inputSchema: {
        channelId: z.string().min(1),
        messageId: z.string().min(1),
        emoji: z.string().min(1).describe("Unicode emoji or name:id custom emoji"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ channelId, messageId, emoji }) => {
      await discord.addReaction(channelId, messageId, emoji);
      return jsonResult({ ok: true });
    },
  );

  registerAdminTools(server, discord, config.guildId);
  return server;
}
