import assert from "node:assert/strict";
import test from "node:test";
import type { DiscordConfig } from "./config.js";
import { DiscordClient } from "./discord.js";

function config(overrides: Partial<DiscordConfig> = {}): DiscordConfig {
  return {
    token: "secret-token",
    guildId: "guild-1",
    allowWrites: false,
    allowDestructiveAdmin: false,
    allowedChannelIds: new Set(),
    ...overrides,
  };
}

test("rejects writes before making a Discord request", async () => {
  let called = false;
  const fetcher: typeof fetch = async () => {
    called = true;
    return new Response();
  };
  const client = new DiscordClient(config(), fetcher);

  await assert.rejects(
    client.sendMessage("channel-1", "hello"),
    /writes are disabled/i,
  );
  assert.equal(called, false);
});

test("rejects channels outside the configured guild", async () => {
  const fetcher: typeof fetch = async () =>
    Response.json({ id: "channel-1", guild_id: "guild-2", type: 0 });
  const client = new DiscordClient(config(), fetcher);

  await assert.rejects(
    client.readMessages("channel-1", 10),
    /does not belong to configured guild guild-1/,
  );
});

test("outgoing messages disable automatic mention parsing", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/channels/channel-1")) {
      return Response.json({ id: "channel-1", guild_id: "guild-1", type: 0 });
    }
    return Response.json({
      id: "message-1",
      channel_id: "channel-1",
      content: "hello @everyone",
      timestamp: "2026-08-08T00:00:00.000Z",
      author: { id: "bot-1", username: "bot", bot: true },
    });
  };
  const client = new DiscordClient(config({ allowWrites: true }), fetcher);

  await client.sendMessage("channel-1", "hello @everyone");

  const body = JSON.parse(String(requests[1]?.init?.body));
  assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.equal(requests[1]?.init?.headers instanceof Headers, false);
  assert.match(String(requests[1]?.init?.body), /hello @everyone/);
});

test("raw admin access rejects paths outside the configured guild", async () => {
  const client = new DiscordClient(config({ allowWrites: true, allowDestructiveAdmin: true }));
  await assert.rejects(
    client.adminRequest("GET", "/guilds/another-guild/roles"),
    /must be scoped to configured guild/,
  );
  await assert.rejects(
    client.adminRequest("GET", "https://discord.com/api/v10/users/@me"),
    /relative Discord API paths/,
  );
});

test("raw admin mutations require the separate destructive flag", async () => {
  const client = new DiscordClient(config({ allowWrites: true }));
  await assert.rejects(
    client.adminRequest("POST", "/guilds/guild-1/channels", { name: "test" }),
    /destructive Discord administration is disabled/i,
  );
});

test("raw admin responses redact credential-like fields", async () => {
  const fetcher: typeof fetch = async () =>
    Response.json({ id: "webhook-1", token: "do-not-return", nested: { secret: "hidden" } });
  const client = new DiscordClient(
    config({ allowWrites: true, allowDestructiveAdmin: true }),
    fetcher,
  );
  const response = await client.adminRequest("GET", "/guilds/guild-1/webhooks");
  assert.deepEqual(response, {
    id: "webhook-1",
    token: "[REDACTED]",
    nested: { secret: "[REDACTED]" },
  });
});

test("raw admin responses redact the token inside a webhook url", async () => {
  const fetcher: typeof fetch = async () =>
    Response.json({
      id: "1538985430681391117",
      name: "GitHub",
      url: "https://discord.com/api/webhooks/1538985430681391117/s3cr3t-tok3n_value",
    });
  const client = new DiscordClient(
    config({ allowWrites: true, allowDestructiveAdmin: true }),
    fetcher,
  );
  const response = await client.adminRequest("GET", "/guilds/guild-1/webhooks");
  assert.deepEqual(response, {
    id: "1538985430681391117",
    name: "GitHub",
    url: "https://discord.com/api/webhooks/1538985430681391117/[REDACTED]",
  });
});
