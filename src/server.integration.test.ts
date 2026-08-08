import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { DiscordConfig } from "./config.js";
import { createServer } from "./server.js";

const config: DiscordConfig = {
  token: "integration-test-token",
  guildId: "100000000000000001",
  allowWrites: false,
  allowDestructiveAdmin: false,
  allowedChannelIds: new Set(),
};

test("MCP client discovers all tools and exercises guarded Discord operations", async (t) => {
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    if (url.endsWith(`/guilds/${config.guildId}`)) {
      return Response.json({ id: config.guildId, name: "Test Guild", owner_id: "200000000000000001" });
    }
    if (url.endsWith(`/guilds/${config.guildId}/channels`)) {
      return Response.json([
        { id: "300000000000000002", guild_id: config.guildId, name: "later", position: 2, type: 0 },
        { id: "300000000000000001", guild_id: config.guildId, name: "general", position: 1, type: 0 },
      ]);
    }
    throw new Error(`Unexpected test request: ${url}`);
  };

  const server = createServer(config, fetcher);
  const client = new Client({ name: "integration-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close();
    await server.close();
  });

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const tools = await client.listTools();
  assert.equal(tools.tools.length, 20);
  assert.ok(tools.tools.some((tool) => tool.name === "discord_send_message"));
  assert.ok(tools.tools.some((tool) => tool.name === "discord_admin_request"));

  const guild = await client.callTool({ name: "discord_get_server", arguments: {} });
  assert.match(JSON.stringify(guild.content), /Test Guild/);

  const channels = await client.callTool({ name: "discord_list_channels", arguments: {} });
  const channelText = JSON.stringify(channels.content);
  assert.ok(channelText.indexOf("general") < channelText.indexOf("later"));

  const write = await client.callTool({
    name: "discord_send_message",
    arguments: { channelId: "300000000000000001", content: "must not send" },
  });
  assert.equal(write.isError, true);
  assert.match(JSON.stringify(write.content), /writes are disabled/i);
  assert.equal(requests.length, 2);
});
