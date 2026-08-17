import type { DiscordConfig } from "./config.js";

const API_BASE = "https://discord.com/api/v10";

export type DiscordGuild = {
  id: string;
  name: string;
  description?: string | null;
  owner_id: string;
};

export type DiscordChannel = {
  id: string;
  guild_id?: string;
  name?: string;
  parent_id?: string | null;
  position?: number;
  type: number;
};

export type DiscordMessage = {
  id: string;
  channel_id: string;
  content: string;
  timestamp: string;
  edited_timestamp?: string | null;
  author: {
    id: string;
    username: string;
    global_name?: string | null;
    bot?: boolean;
  };
  referenced_message?: DiscordMessage | null;
};

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  reason?: string;
};

export class DiscordClient {
  constructor(
    private readonly config: DiscordConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.fetcher(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bot ${this.config.token}`,
        "Content-Type": "application/json",
        "User-Agent": "DiscordBotMCP/1.0",
        ...(options.reason
          ? { "X-Audit-Log-Reason": encodeURIComponent(options.reason).slice(0, 512) }
          : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 1_000);
      throw new Error(
        `Discord API ${response.status} ${response.statusText}: ${detail || "No response body"}`,
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  private ensureWritesEnabled(): void {
    if (!this.config.allowWrites) {
      throw new Error(
        "Discord writes are disabled. Set DISCORD_ALLOW_WRITES=true in this operator's local MCP configuration.",
      );
    }
  }

  private ensureDestructiveAdminEnabled(): void {
    if (!this.config.allowDestructiveAdmin) {
      throw new Error(
        "Destructive Discord administration is disabled. Set DISCORD_ALLOW_DESTRUCTIVE_ADMIN=true in this operator's local MCP configuration.",
      );
    }
  }

  private async ensureChannelAllowed(channelId: string): Promise<void> {
    if (
      this.config.allowedChannelIds.size > 0 &&
      !this.config.allowedChannelIds.has(channelId)
    ) {
      throw new Error(`Channel ${channelId} is not in DISCORD_ALLOWED_CHANNEL_IDS.`);
    }

    const channel = await this.request<DiscordChannel>(`/channels/${channelId}`);
    if (channel.guild_id !== this.config.guildId) {
      throw new Error(
        `Channel ${channelId} does not belong to configured guild ${this.config.guildId}.`,
      );
    }
  }

  getGuild(): Promise<DiscordGuild> {
    return this.request(`/guilds/${this.config.guildId}`);
  }

  async listChannels(): Promise<DiscordChannel[]> {
    const channels = await this.request<DiscordChannel[]>(
      `/guilds/${this.config.guildId}/channels`,
    );
    return channels
      .filter(
        (channel) =>
          this.config.allowedChannelIds.size === 0 ||
          this.config.allowedChannelIds.has(channel.id),
      )
      .sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
  }

  async readMessages(channelId: string, limit: number): Promise<DiscordMessage[]> {
    await this.ensureChannelAllowed(channelId);
    return this.request(
      `/channels/${channelId}/messages?limit=${Math.max(1, Math.min(100, limit))}`,
    );
  }

  async sendMessage(
    channelId: string,
    content: string,
    replyToMessageId?: string,
  ): Promise<DiscordMessage> {
    this.ensureWritesEnabled();
    await this.ensureChannelAllowed(channelId);

    return this.request(`/channels/${channelId}/messages`, {
      method: "POST",
      body: {
        content,
        allowed_mentions: { parse: [] },
        ...(replyToMessageId
          ? {
              message_reference: {
                message_id: replyToMessageId,
                channel_id: channelId,
                guild_id: this.config.guildId,
                fail_if_not_exists: true,
              },
            }
          : {}),
      },
    });
  }

  async createThread(
    channelId: string,
    name: string,
    autoArchiveMinutes: 60 | 1440 | 4320 | 10080,
  ): Promise<DiscordChannel> {
    this.ensureWritesEnabled();
    await this.ensureChannelAllowed(channelId);
    return this.request(`/channels/${channelId}/threads`, {
      method: "POST",
      body: {
        name,
        auto_archive_duration: autoArchiveMinutes,
        type: 11,
      },
    });
  }

  async addReaction(
    channelId: string,
    messageId: string,
    emoji: string,
  ): Promise<void> {
    this.ensureWritesEnabled();
    await this.ensureChannelAllowed(channelId);
    await this.request(
      `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`,
      { method: "PUT" },
    );
  }

  async adminRequest(
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    reason?: string,
  ): Promise<unknown> {
    const normalizedPath = path.trim();
    if (
      !normalizedPath.startsWith("/") ||
      normalizedPath.startsWith("//") ||
      normalizedPath.includes("..") ||
      /^https?:/i.test(normalizedPath)
    ) {
      throw new Error("Admin paths must be relative Discord API paths without traversal.");
    }

    const guildPrefix = `/guilds/${this.config.guildId}`;
    const guildScoped =
      normalizedPath === guildPrefix ||
      normalizedPath.startsWith(`${guildPrefix}/`) ||
      normalizedPath.startsWith(`${guildPrefix}?`);

    const channelMatch = normalizedPath.match(/^\/channels\/([0-9]+)(?:[/?]|$)/);
    let channelScoped = false;
    if (channelMatch?.[1]) {
      await this.ensureChannelAllowed(channelMatch[1]);
      channelScoped = true;
    }

    const webhookMatch = normalizedPath.match(/^\/webhooks\/([0-9]+)(?:[/?]|$)/);
    let webhookScoped = false;
    if (webhookMatch?.[1] && !normalizedPath.match(/^\/webhooks\/[0-9]+\/[^/?]+/)) {
      const webhook = await this.request<{ guild_id?: string }>(
        `/webhooks/${webhookMatch[1]}`,
      );
      webhookScoped = webhook.guild_id === this.config.guildId;
    }

    if (!guildScoped && !channelScoped && !webhookScoped) {
      throw new Error(
        `Admin path must be scoped to configured guild ${this.config.guildId}, one of its channels, or one of its webhooks.`,
      );
    }

    if (method !== "GET") {
      this.ensureWritesEnabled();
      this.ensureDestructiveAdminEnabled();
    }

    const result = await this.request(normalizedPath, { method, body, reason });
    return redactSecrets(result);
  }
}

// Webhook URLs embed the webhook token in the final path segment, so a response
// can leak a live credential through a key that is not itself named like one —
// Discord returns both `token` and `url` when a webhook is created. Redact the
// token portion by value, keeping the webhook id, which is not sensitive.
const WEBHOOK_URL_TOKEN = /(https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/)[\w-]+/gi;

function redactSecrets(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(WEBHOOK_URL_TOKEN, "$1[REDACTED]");
  }
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        /token|secret|password/i.test(key) ? "[REDACTED]" : redactSecrets(nested),
      ]),
    );
  }
  return value;
}

export function simplifyMessage(message: DiscordMessage) {
  return {
    id: message.id,
    channelId: message.channel_id,
    author: message.author.global_name ?? message.author.username,
    authorId: message.author.id,
    isBot: Boolean(message.author.bot),
    content: message.content,
    timestamp: message.timestamp,
    editedTimestamp: message.edited_timestamp ?? null,
    replyToMessageId: message.referenced_message?.id ?? null,
  };
}
