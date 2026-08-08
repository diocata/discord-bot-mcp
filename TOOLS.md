# Tool reference

All tools operate as the configured Discord bot and are scoped to one guild.

| Tool | Purpose |
| --- | --- |
| `discord_get_server` | Read configured server details |
| `discord_list_channels` | List allowed server channels |
| `discord_read_messages` | Read recent channel messages |
| `discord_send_message` | Send a message or reply |
| `discord_create_thread` | Create a public text-channel thread |
| `discord_add_reaction` | Add a bot reaction |
| `discord_admin_server` | Read/update server settings and prune members |
| `discord_admin_channels` | Create/update/delete/reorder rooms and permissions |
| `discord_admin_roles` | Create/update/delete/reorder roles |
| `discord_admin_members` | Inspect members; roles, timeouts, voice, kicks, bans |
| `discord_admin_messages` | Get/edit/delete/bulk-delete/pin messages |
| `discord_admin_threads` | Active threads, updates, and thread membership |
| `discord_admin_events` | Scheduled events |
| `discord_admin_automod` | AutoMod rules |
| `discord_admin_emojis` | Server emojis |
| `discord_admin_stickers` | Server stickers |
| `discord_admin_webhooks` | Guild/channel webhooks with token redaction |
| `discord_admin_invites` | List and create invites |
| `discord_admin_audit_log` | Read audit events and filters |
| `discord_admin_request` | Advanced guarded Discord REST API access |

Ordinary mutation tools require `DISCORD_ALLOW_WRITES=true`. Admin/destructive
mutations and non-GET raw requests require both write flags. The bot must also
have the corresponding Discord permission.

Request bodies use Discord's REST API JSON shapes. Refer to the official
[Discord API reference](https://discord.com/developers/docs/reference) when
using grouped admin tools or `discord_admin_request`.
