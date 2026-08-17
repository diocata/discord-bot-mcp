import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DiscordClient } from "./discord.js";

type AdminMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

const snowflake = z.string().regex(/^[0-9]+$/, "Expected a Discord snowflake ID");
// MCP clients may send this free-form field either as a JSON object or as a
// JSON-encoded string. Parse the string form here, because the request body is
// JSON.stringify-ed downstream and a string would otherwise be double-encoded,
// reaching Discord as a quoted string rather than an object.
export const dataSchema = z
  .preprocess((value) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }, z.unknown())
  .optional()
  .describe("Discord API JSON request body, as an object or a JSON-encoded string");
const reasonSchema = z.string().max(512).optional().describe("Discord audit-log reason");

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is required for this operation.`);
  return value;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const values = Object.entries(params).filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined);
  if (values.length === 0) return "";
  return `?${new URLSearchParams(values.map(([key, value]) => [key, String(value)])).toString()}`;
}

function result(value: unknown) {
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(value ?? null, null, 2) },
    ],
  };
}

async function call(
  discord: DiscordClient,
  method: AdminMethod,
  path: string,
  data?: unknown,
  reason?: string,
) {
  return result(await discord.adminRequest(method, path, data, reason));
}

const adminAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
} as const;

export function registerAdminTools(
  server: McpServer,
  discord: DiscordClient,
  guildId: string,
): void {
  server.registerTool(
    "discord_admin_server",
    {
      description: "Read or modify the configured Discord server's settings.",
      inputSchema: {
        operation: z.enum(["get", "update", "preview_prune_count", "prune"]),
        data: dataSchema,
        days: z.number().int().min(1).max(30).optional(),
        includeRoles: z.string().optional(),
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, data, days, includeRoles, reason }) => {
      if (operation === "get") return call(discord, "GET", `/guilds/${guildId}`);
      if (operation === "update") return call(discord, "PATCH", `/guilds/${guildId}`, data, reason);
      const suffix = query({ days, include_roles: includeRoles });
      return call(
        discord,
        operation === "prune" ? "POST" : "GET",
        `/guilds/${guildId}/prune${suffix}`,
        operation === "prune" ? data : undefined,
        reason,
      );
    },
  );

  server.registerTool(
    "discord_admin_channels",
    {
      description: "List, create, update, delete, reorder, or change permission overwrites for rooms and categories.",
      inputSchema: {
        operation: z.enum(["list", "create", "update", "delete", "reorder", "set_permission", "delete_permission"]),
        channelId: snowflake.optional(),
        targetId: snowflake.optional().describe("Role or member ID for a permission overwrite"),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, channelId, targetId, data, reason }) => {
      if (operation === "list") return call(discord, "GET", `/guilds/${guildId}/channels`);
      if (operation === "create") return call(discord, "POST", `/guilds/${guildId}/channels`, data, reason);
      if (operation === "reorder") return call(discord, "PATCH", `/guilds/${guildId}/channels`, data, reason);
      const id = required(channelId, "channelId");
      if (operation === "update") return call(discord, "PATCH", `/channels/${id}`, data, reason);
      if (operation === "delete") return call(discord, "DELETE", `/channels/${id}`, undefined, reason);
      const overwriteId = required(targetId, "targetId");
      return call(
        discord,
        operation === "set_permission" ? "PUT" : "DELETE",
        `/channels/${id}/permissions/${overwriteId}`,
        operation === "set_permission" ? data : undefined,
        reason,
      );
    },
  );

  server.registerTool(
    "discord_admin_roles",
    {
      description: "List, create, update, reorder, or delete server roles.",
      inputSchema: {
        operation: z.enum(["list", "create", "update", "reorder", "delete"]),
        roleId: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, roleId, data, reason }) => {
      const base = `/guilds/${guildId}/roles`;
      if (operation === "list") return call(discord, "GET", base);
      if (operation === "create") return call(discord, "POST", base, data, reason);
      if (operation === "reorder") return call(discord, "PATCH", base, data, reason);
      const id = required(roleId, "roleId");
      return call(discord, operation === "delete" ? "DELETE" : "PATCH", `${base}/${id}`, data, reason);
    },
  );

  server.registerTool(
    "discord_admin_members",
    {
      description: "Inspect or administer members, roles, timeouts, voice state, kicks, and bans.",
      inputSchema: {
        operation: z.enum(["list", "search", "get", "update", "add_role", "remove_role", "kick", "ban", "unban", "list_bans"]),
        userId: snowflake.optional(),
        roleId: snowflake.optional(),
        search: z.string().optional(),
        limit: z.number().int().min(1).max(1000).optional(),
        after: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, userId, roleId, search, limit, after, data, reason }) => {
      const base = `/guilds/${guildId}`;
      if (operation === "list") return call(discord, "GET", `${base}/members${query({ limit, after })}`);
      if (operation === "search") return call(discord, "GET", `${base}/members/search${query({ query: required(search, "search"), limit })}`);
      if (operation === "list_bans") return call(discord, "GET", `${base}/bans${query({ limit, after })}`);
      const memberId = required(userId, "userId");
      if (operation === "get") return call(discord, "GET", `${base}/members/${memberId}`);
      if (operation === "update") return call(discord, "PATCH", `${base}/members/${memberId}`, data, reason);
      if (operation === "kick") return call(discord, "DELETE", `${base}/members/${memberId}`, undefined, reason);
      if (operation === "ban") return call(discord, "PUT", `${base}/bans/${memberId}`, data, reason);
      if (operation === "unban") return call(discord, "DELETE", `${base}/bans/${memberId}`, undefined, reason);
      const assignedRoleId = required(roleId, "roleId");
      return call(
        discord,
        operation === "add_role" ? "PUT" : "DELETE",
        `${base}/members/${memberId}/roles/${assignedRoleId}`,
        undefined,
        reason,
      );
    },
  );

  server.registerTool(
    "discord_admin_messages",
    {
      description: "Get, edit, delete, bulk-delete, pin, unpin, or list pinned messages.",
      inputSchema: {
        operation: z.enum(["get", "edit", "delete", "bulk_delete", "pin", "unpin", "list_pins"]),
        channelId: snowflake,
        messageId: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, channelId, messageId, data, reason }) => {
      const base = `/channels/${channelId}`;
      if (operation === "bulk_delete") return call(discord, "POST", `${base}/messages/bulk-delete`, data, reason);
      if (operation === "list_pins") return call(discord, "GET", `${base}/messages/pins`);
      const id = required(messageId, "messageId");
      if (operation === "get") return call(discord, "GET", `${base}/messages/${id}`);
      if (operation === "edit") return call(discord, "PATCH", `${base}/messages/${id}`, data, reason);
      if (operation === "delete") return call(discord, "DELETE", `${base}/messages/${id}`, undefined, reason);
      return call(discord, operation === "pin" ? "PUT" : "DELETE", `${base}/pins/${id}`, undefined, reason);
    },
  );

  server.registerTool(
    "discord_admin_threads",
    {
      description: "List active threads or update and manage thread membership.",
      inputSchema: {
        operation: z.enum(["list_active", "update", "list_members", "add_member", "remove_member", "join", "leave"]),
        threadId: snowflake.optional(),
        userId: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, threadId, userId, data, reason }) => {
      if (operation === "list_active") return call(discord, "GET", `/guilds/${guildId}/threads/active`);
      const id = required(threadId, "threadId");
      if (operation === "update") return call(discord, "PATCH", `/channels/${id}`, data, reason);
      if (operation === "list_members") return call(discord, "GET", `/channels/${id}/thread-members?with_member=true`);
      if (operation === "join" || operation === "leave") return call(discord, operation === "join" ? "PUT" : "DELETE", `/channels/${id}/thread-members/@me`);
      const memberId = required(userId, "userId");
      return call(discord, operation === "add_member" ? "PUT" : "DELETE", `/channels/${id}/thread-members/${memberId}`);
    },
  );

  registerGuildCollectionTool(server, discord, guildId, {
    name: "discord_admin_events",
    description: "List, create, update, or delete scheduled server events.",
    segment: "scheduled-events",
  });
  registerGuildCollectionTool(server, discord, guildId, {
    name: "discord_admin_automod",
    description: "List, get, create, update, or delete AutoMod rules.",
    segment: "auto-moderation/rules",
  });
  registerGuildCollectionTool(server, discord, guildId, {
    name: "discord_admin_emojis",
    description: "List, get, create, update, or delete server emojis.",
    segment: "emojis",
  });
  registerGuildCollectionTool(server, discord, guildId, {
    name: "discord_admin_stickers",
    description: "List, get, create, update, or delete server stickers using JSON-capable endpoints.",
    segment: "stickers",
  });

  server.registerTool(
    "discord_admin_webhooks",
    {
      description: "List, create, update, or delete webhooks. Returned webhook tokens are always redacted.",
      inputSchema: {
        operation: z.enum(["list_guild", "list_channel", "create", "update", "delete"]),
        channelId: snowflake.optional(),
        webhookId: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, channelId, webhookId, data, reason }) => {
      if (operation === "list_guild") return call(discord, "GET", `/guilds/${guildId}/webhooks`);
      if (operation === "list_channel") return call(discord, "GET", `/channels/${required(channelId, "channelId")}/webhooks`);
      if (operation === "create") return call(discord, "POST", `/channels/${required(channelId, "channelId")}/webhooks`, data, reason);
      const id = required(webhookId, "webhookId");
      return call(discord, operation === "delete" ? "DELETE" : "PATCH", `/webhooks/${id}`, data, reason);
    },
  );

  server.registerTool(
    "discord_admin_invites",
    {
      description: "List or create invites for the server/channels. Deletion is available through the guarded raw admin tool.",
      inputSchema: {
        operation: z.enum(["list_guild", "list_channel", "create"]),
        channelId: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, channelId, data, reason }) => {
      if (operation === "list_guild") return call(discord, "GET", `/guilds/${guildId}/invites`);
      const id = required(channelId, "channelId");
      return call(discord, operation === "create" ? "POST" : "GET", `/channels/${id}/invites`, data, reason);
    },
  );

  server.registerTool(
    "discord_admin_audit_log",
    {
      description: "Read the server audit log with Discord's standard filters.",
      inputSchema: {
        userId: snowflake.optional(),
        actionType: z.number().int().optional(),
        before: snowflake.optional(),
        after: snowflake.optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ userId, actionType, before, after, limit }) =>
      call(discord, "GET", `/guilds/${guildId}/audit-logs${query({ user_id: userId, action_type: actionType, before, after, limit })}`),
  );

  server.registerTool(
    "discord_admin_request",
    {
      description: "Advanced access to any Discord REST endpoint scoped to the configured guild, its channels, or its webhooks. Non-GET calls require destructive admin to be enabled locally. Full URLs and cross-guild paths are rejected; returned secrets are redacted.",
      inputSchema: {
        method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
        path: z.string().startsWith("/").describe("Discord API path without /api/v10, for example /guilds/{guildId}/roles"),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ method, path, data, reason }) => call(discord, method, path, data, reason),
  );
}

function registerGuildCollectionTool(
  server: McpServer,
  discord: DiscordClient,
  guildId: string,
  options: { name: string; description: string; segment: string },
): void {
  server.registerTool(
    options.name,
    {
      description: options.description,
      inputSchema: {
        operation: z.enum(["list", "get", "create", "update", "delete"]),
        itemId: snowflake.optional(),
        data: dataSchema,
        reason: reasonSchema,
      },
      annotations: adminAnnotations,
    },
    async ({ operation, itemId, data, reason }) => {
      const base = `/guilds/${guildId}/${options.segment}`;
      if (operation === "list") return call(discord, "GET", base);
      if (operation === "create") return call(discord, "POST", base, data, reason);
      const id = required(itemId, "itemId");
      if (operation === "get") return call(discord, "GET", `${base}/${id}`);
      return call(discord, operation === "delete" ? "DELETE" : "PATCH", `${base}/${id}`, data, reason);
    },
  );
}
