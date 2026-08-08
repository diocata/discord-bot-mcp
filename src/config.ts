import { execFileSync } from "node:child_process";

export type DiscordConfig = {
  token: string;
  guildId: string;
  allowWrites: boolean;
  allowDestructiveAdmin: boolean;
  allowedChannelIds: ReadonlySet<string>;
};

export function parseBoolean(value: string | undefined): boolean {
  return value === "1" || value?.toLowerCase() === "true";
}

export function parseChannelIds(value: string | undefined): ReadonlySet<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

function required(name: string, value: string | undefined): string {
  if (!value?.trim()) {
    throw new Error(`${name} is required.`);
  }
  return value.trim();
}

function readTokenFromKeychain(
  service: string,
  account: string | undefined,
): string {
  if (process.platform !== "darwin") {
    throw new Error(
      "DISCORD_KEYCHAIN_SERVICE is only supported on macOS. Set DISCORD_BOT_TOKEN instead.",
    );
  }

  const args = ["find-generic-password", "-s", service];
  if (account?.trim()) {
    args.push("-a", account.trim());
  }
  args.push("-w");

  try {
    return execFileSync("/usr/bin/security", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw new Error(
      `No Discord token was found in macOS Keychain for service ${JSON.stringify(service)}.`,
    );
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): DiscordConfig {
  const keychainService = env.DISCORD_KEYCHAIN_SERVICE?.trim();
  const token = keychainService
    ? readTokenFromKeychain(keychainService, env.DISCORD_KEYCHAIN_ACCOUNT)
    : required("DISCORD_BOT_TOKEN", env.DISCORD_BOT_TOKEN);

  return {
    token: required("Discord bot token", token),
    guildId: required("DISCORD_GUILD_ID", env.DISCORD_GUILD_ID),
    allowWrites: parseBoolean(env.DISCORD_ALLOW_WRITES),
    allowDestructiveAdmin: parseBoolean(env.DISCORD_ALLOW_DESTRUCTIVE_ADMIN),
    allowedChannelIds: parseChannelIds(env.DISCORD_ALLOWED_CHANNEL_IDS),
  };
}
