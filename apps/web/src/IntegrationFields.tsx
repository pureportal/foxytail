import type { Integration } from "@foxytail/contracts";
import { Disclosure } from "./Disclosure";

export function downloadFolders(data: FormData) {
  const remote = String(data.get("remote_root") ?? "").trim();
  const local = String(data.get("local_root") ?? "").trim();
  return remote || local ? { remote_root: remote, local_root: local } : null;
}

export function IntegrationFields({
  kind,
  integration,
  onKind,
}: {
  kind: string;
  integration?: Integration;
  onKind?: (kind: string) => void;
}) {
  const folders = (
    <>
      <label>
        SABnzbd completed folder
        <input
          name="remote_root"
          maxLength={4096}
          spellCheck={false}
          defaultValue={integration?.download_path?.remote_root}
        />
      </label>
      <label>
        Same folder on this server
        <input
          name="local_root"
          maxLength={4096}
          spellCheck={false}
          defaultValue={integration?.download_path?.local_root}
        />
      </label>
    </>
  );
  return (
    <>
      <label>
        Name
        <input name="name" required maxLength={80} defaultValue={integration?.name} />
      </label>
      {onKind && (
        <label>
          Provider
          <select name="kind" value={kind} onChange={(event) => onKind(event.target.value)}>
            <option value="sabnzbd">SABnzbd</option>
            <option value="musicbrainz">MusicBrainz</option>
            <option value="anilist">AniList</option>
            <option value="newznab">Indexer (Newznab)</option>
          </select>
        </label>
      )}
      {!integration && kind === "musicbrainz" && (
        <label>
          Contact email
          <input name="contact" type="email" required maxLength={254} />
        </label>
      )}
      {!integration && ["musicbrainz", "anilist"].includes(kind) && (
        <Disclosure>
          <label>
            Cache duration (seconds)
            <input name="cache_ttl_seconds" type="number" min={0} max={86400} defaultValue={0} />
          </label>
        </Disclosure>
      )}
      <label>
        URL
        <input
          name="url"
          required
          maxLength={2048}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          defaultValue={integration?.base_url}
        />
      </label>
      {!["musicbrainz", "anilist"].includes(kind) && (
        <label>
          API key
          <input
            name="secret"
            type="password"
            maxLength={4096}
            autoComplete="new-password"
            placeholder={integration ? "Unchanged" : undefined}
          />
        </label>
      )}
      {kind === "sabnzbd" &&
        (integration ? (
          folders
        ) : (
          <Disclosure
            label="Different folders on this server"
            expandedLabel="Different folders on this server"
          >
            {folders}
          </Disclosure>
        ))}
    </>
  );
}
