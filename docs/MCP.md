# MCP

Foxytail serves a remote MCP server at `https://<your server>/mcp`. Agents search the library, find and request titles, follow requests and downloads, and play titles on the household's TVs and phones, with the same permissions as the account that connected them.

## Connecting

Use the full MCP URL when adding the connector:

```text
https://media.example.com/mcp
```

Settings → Agents has four pages for grown-ups in a browser:

- **Connect an agent** opens or copies the setup for Machdoch, Lifie, machdoch.cloud and common MCP clients, for example `claude mcp add --transport http foxytail https://media.example.com/mcp`.
- **Connected apps** lists every connected app and access token and disconnects it.
- **Access tokens** creates a token for clients without OAuth. It is shown once and expires after 30 days, 90 days or one year. Creating one needs a sign-in within the last ten minutes.
- **Webhooks** sends Foxytail events to an HTTPS URL, shows the signing secret once and lists recent deliveries.

`/settings/connect-agent`, `/settings/connected-apps`, `/settings/access-tokens` and `/settings/webhooks` open these pages.

## Authorization

Foxytail is its own authorization server. Clients discover it through `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`, and register with a client ID metadata document or at `/oauth/register`. Authorization uses PKCE S256 and binds every token to the `/mcp` resource.

The consent page shows the app and the requested access to the signed-in household member. The app then acts as that account, with its permissions checked on every call. Signing out everywhere, deleting the account or disconnecting the app ends its access.

| Scope         | Access                                                                            |
| ------------- | --------------------------------------------------------------------------------- |
| `mcp:read`    | Browse the library, requests, downloads and playback devices                      |
| `mcp:write`   | Request titles, change requests and the watchlist, control playback and downloads |
| `mcp:execute` | Create webhook subscriptions                                                      |

The TV, Android and Windows apps keep their own device sign-in. Their tokens never work on `/mcp`.

## Tools

The most common tasks are their own tools; every other operation is reachable through `search_operations`, `run_read_operation`, `run_write_operation` and `run_script`. [MCP tools](mcp-tools.md) lists them, generated from `openapi/foxytail.tools.json`.

Choosing artwork, matching metadata in the editors and changing server settings stay in the app.

## Events

| Event                        | Sent when                                  | Data                                   |
| ---------------------------- | ------------------------------------------ | -------------------------------------- |
| `foxytail.request.created`   | Someone asks for a title                   | `requestId`, `title`, `kind`, `status` |
| `foxytail.request.completed` | A requested title can be played            | `requestId`, `title`, `kind`           |
| `foxytail.media.added`       | A download for a request is in the library | `requestId`, `title`, `kind`           |

Events are signed with Standard Webhooks. A subscription receives an event only when its owner asked for the title or, for administrators, when the request is not protected. Failed deliveries are retried; a subscription that keeps failing is disabled and the server logs it. Webhook URLs must be public HTTPS addresses unless the server runs with `MEDIA_ALLOW_LOCAL_HTTP=true`.

## Resources and prompts

Library titles, movies, series, albums, artists, books, franchises, playlists, requests and YouTube channels, playlists and videos are resources (`foxytail://<type>/<id>`) that clients can attach as context. `/open/<type>/<id>` opens them in the web app.

- `whats_new` summarizes what was added to the library and which requests finished recently.
- `movie_night` suggests three movies from the library and offers to play one.
- `add_to_library` checks whether the library has a title and requests it when it does not.

## Deployment

`MEDIA_PUBLIC_BASE_URL` is the OAuth issuer and the origin of the MCP resource. Forward `/mcp`, `/oauth/`, `/.well-known/`, `/open/`, `/icon.svg` and `/icon-512.png` to the server with the public host unchanged, and do not put `/mcp` behind an authentication layer that replaces its OAuth challenges.

Every tool call is recorded with its app and tool for 30 days.

## Checks

| Command                                                          | Checks                                                                                         |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm test:conformance`                                          | The PurePortal conformance suite against a test server on PostgreSQL and Redis                 |
| `pnpm test:parity`                                               | Browser flows use only operations agents can reach; writes `docs/agent-parity.md`              |
| `npx pureportal-evals run tests/evals/suite.ts --harness claude` | Agents solve household tasks through `/mcp`; needs a debug build, PostgreSQL, Redis and FFmpeg |
