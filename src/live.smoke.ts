import { loadConfig } from "./config.js";
import { DiscordClient } from "./discord.js";

const config = loadConfig();
const client = new DiscordClient({
  ...config,
  allowWrites: false,
  allowDestructiveAdmin: false,
});

const guild = await client.getGuild();
const channels = await client.listChannels();

if (guild.id !== config.guildId) {
  throw new Error("Discord returned a guild other than DISCORD_GUILD_ID.");
}
if (!guild.name.trim()) {
  throw new Error("Discord returned a guild without a name.");
}
if (channels.some((channel) => channel.guild_id && channel.guild_id !== config.guildId)) {
  throw new Error("Discord returned a channel outside DISCORD_GUILD_ID.");
}

console.log(`Live read-only smoke test passed for one guild with ${channels.length} visible channels.`);
