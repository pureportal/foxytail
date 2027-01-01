# Foxytail MCP tools

Generated from `openapi/foxytail.tools.json`.

## Tools

| Tool | Title | Access | Description |
|---|---|---|---|
| `approve_request` | Approve a request | Write | Approves a request that waits for approval, so the server starts looking for releases. |
| `cancel_request` | Cancel a request | Write | Withdraws the caller's request while it waits for approval, is monitored or needs attention. |
| `control_download` | Pause, resume, remove or import a download | Write | Controls one download of the download client: `pause`, `resume`, `delete`, or confirm an import review. |
| `control_playback` | Play or control playback on a device | Write | Sends a command to a device from `list_playback_devices`: play a movie, a series, a book, a list of tracks or any library title, or pause, resume, seek, skip, change the volume, the episode, the audio or the subtitles, or stop playback. |
| `delete_webhook_subscription` | Delete a webhook subscription | Write, destructive | Stops sending events to the subscription's URL and deletes it. |
| `discover_titles` | Browse titles to request | Read | Lists trending, popular, new, upcoming or top-rated movies, series, books and comics from the metadata providers, or titles matching a genre, year or text. |
| `find_titles` | Find titles on a provider | Write | Searches a metadata provider such as TMDB, MusicBrainz, AniList or Open Library for movies, series, music, books or comics, including ones not in the library. |
| `get_download_queue` | Get the download queue | Read | Shows what the download client is doing: queued and active downloads with progress and speed, recent history, pending release submissions and free disk space. |
| `get_item` | Get a title | Read | Returns one library item, such as a movie, episode, track or book, with its metadata, artwork, watch progress and files. |
| `get_person` | Get a person's titles | Read | Returns a person credited in the library with the movies and series they worked on and their roles, newest first. |
| `get_request` | Get a request | Read | Returns one request with its status history, the episodes it covers and the library items it brought in. |
| `get_wanted_settings` | Get the wanted list settings | Read | Returns which kinds of media the server looks for on its own, such as upgrades and missing episodes, and in which quality. |
| `list_event_types` | List event types | Read | Lists the events this app can send to a webhook subscription, with what each one means. |
| `list_new_episodes` | List new episodes | Read | Lists the first unwatched new episode of every series the caller watches or follows, newest first. |
| `list_notifications` | List notifications | Read | Lists what is ready to watch, which followed series have new episodes, which requests need an administrator's approval and when the server's AI sign-in ends soon, newest first. |
| `list_playback_devices` | List devices that can play | Read | Lists the household's TVs, phones and computers that are open and can be controlled remotely right now, with what each one is playing. |
| `list_requests` | List requests | Read | Lists the media requests the caller can see, open ones first, then by last change. |
| `list_upcoming_episodes` | List episodes that air soon | Read | Lists when the next episodes of the series the current person follows or requested air, soonest first. |
| `list_watchlist` | List the watchlist | Read | Lists the titles the caller saved to watch later, newest first. |
| `list_webhook_subscriptions` | List webhook subscriptions | Read | Lists the webhook subscriptions of the signed-in user with their URL, event types and whether delivery is disabled. |
| `request_title` | Request a title from a provider result | Write | Requests a title found with `find_titles`, identified by its provider reference, so the server finds and downloads it. |
| `retry_request` | Search again for a request | Write | Starts a new release search for a request that is monitored or needs attention, for example after a failed download or import. |
| `save_watchlist_entry` | Add to or remove from the watchlist | Write | Saves a movie or series to the caller's watchlist, or removes it with `saved: false`. |
| `search_library` | Search the library | Read | Searches and browses the household library: movies, series, episodes, music, books and comics. |
| `search_people` | Search people | Read | Finds actors, directors and other people credited in the library's movies and series by name, best match first. |
| `search_operations` | Search operations | Read | Finds operations by what you want to do, in the user's words. |
| `run_read_operation` | Run a read operation | Read | Runs one read operation found with search_operations, with its input object. |
| `run_write_operation` | Run a write operation | Write, destructive | Runs one write operation found with search_operations, with its input object. |
| `run_script` | Run a read-only script | Read | Runs JavaScript to join, filter or aggregate many reads in one call. |

## Events

| Event | Description |
|---|---|
| `foxytail.media.added` | A download for a request was imported into the library. |
| `foxytail.request.completed` | A requested title is in the library and can be played. |
| `foxytail.request.created` | Someone asked for a title. |
