import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { NamingPreview, NamingScheme, NamingSettings as Settings } from "@foxytail/contracts";
import { message, namingProblemText } from "@foxytail/features";
import "./decisions.css";

const kindLabels: Record<string, string> = {
  movie: "Movies",
  series: "Series",
  anime: "Anime",
};

type Field = "folder" | "file";

export function NamingSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [kind, setKind] = useState("movie");
  const [folder, setFolder] = useState("");
  const [file, setFile] = useState("");
  const [preview, setPreview] = useState<NamingPreview | null>(null);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const focused = useRef<Field>("file");
  const inputs = useRef<Record<Field, HTMLInputElement | null>>({ folder: null, file: null });
  const sequence = useRef(0);
  const adopt = useCallback((scheme: NamingScheme | undefined) => {
    if (!scheme) return;
    setFolder(scheme.folder);
    setFile(scheme.file);
    setSaved(false);
  }, []);
  const load = useCallback(async () => {
    const value = await api.request<Settings>("/api/v1/naming");
    setSettings(value);
    return value;
  }, [api]);
  useEffect(() => {
    void run(async () => {
      const value = await load();
      adopt(value.schemes.find((scheme) => scheme.kind === "movie"));
    });
  }, [run, load, adopt]);
  useEffect(() => {
    if (!folder || !file) return;
    const attempt = ++sequence.current;
    const timer = setTimeout(() => {
      void api
        .request<NamingPreview>(`/api/v1/naming/${kind}/preview`, "POST", { folder, file })
        .then((value) => {
          if (attempt === sequence.current) {
            setPreview(value);
            setProblem("");
          }
        })
        .catch((error: unknown) => {
          if (attempt === sequence.current) setProblem(message(error));
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [api, kind, folder, file]);
  const scheme = settings?.schemes.find((entry) => entry.kind === kind);
  const dirty = Boolean(scheme) && (scheme!.folder !== folder || scheme!.file !== file);
  const standard =
    Boolean(scheme) && folder === scheme!.standard_folder && file === scheme!.standard_file;
  const issue = preview?.problem;
  function insert(token: string) {
    const field = focused.current;
    const input = inputs.current[field];
    const value = field === "folder" ? folder : file;
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}{${token}}${value.slice(end)}`;
    (field === "folder" ? setFolder : setFile)(next);
    setSaved(false);
    requestAnimationFrame(() => {
      input?.focus();
      const position = start + token.length + 2;
      input?.setSelectionRange(position, position);
    });
  }
  function save() {
    setBusy(true);
    void run(async () => {
      try {
        await api.request(`/api/v1/naming/${kind}`, "PUT", { folder, file });
        await load();
        setSaved(true);
      } finally {
        setBusy(false);
      }
    });
  }
  const tokens = settings?.tokens.filter((token) => kind !== "movie" || !token.episodic) ?? [];
  return (
    <section className="settings-section" aria-label="Folder and file names">
      <div className="section-heading">
        <h2>Folder and file names</h2>
      </div>
      <div className="view-tabs naming-kinds" role="group" aria-label="Library type">
        {Object.entries(kindLabels).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-current={kind === value ? "page" : undefined}
            onClick={() => {
              setKind(value);
              setPreview(null);
              adopt(settings?.schemes.find((entry) => entry.kind === value));
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="naming-fields">
          <label>
            Folder
            <input
              ref={(element) => {
                inputs.current.folder = element;
              }}
              value={folder}
              maxLength={500}
              spellCheck={false}
              aria-invalid={issue?.field === "folder" || undefined}
              onFocus={() => {
                focused.current = "folder";
              }}
              onChange={(event) => {
                setFolder(event.target.value);
                setSaved(false);
              }}
            />
          </label>
          <label>
            File
            <input
              ref={(element) => {
                inputs.current.file = element;
              }}
              value={file}
              maxLength={500}
              spellCheck={false}
              aria-invalid={issue?.field === "file" || undefined}
              onFocus={() => {
                focused.current = "file";
              }}
              onChange={(event) => {
                setFile(event.target.value);
                setSaved(false);
              }}
            />
          </label>
        </div>
        <div className="naming-tokens" role="group" aria-label="Insert token">
          {tokens.map((token) => (
            <button key={token.name} type="button" onClick={() => insert(token.name)}>
              {`{${token.name}}`}
            </button>
          ))}
        </div>
        <p className="naming-hint">
          Text inside &lt; &gt; disappears when a token in it has no value. Use / in the file name
          to add a subfolder.
        </p>
        {issue && (
          <p className="naming-problem" role="alert">
            {namingProblemText[issue.code]?.(issue.detail) ?? issue.code}
          </p>
        )}
        {problem && (
          <p className="naming-problem" role="alert">
            {problem}
          </p>
        )}
        {preview && preview.samples.length > 0 && (
          <ul className="naming-preview" aria-label="Preview">
            {preview.samples.map((sample) => (
              <li key={sample.path}>{sample.path}</li>
            ))}
          </ul>
        )}
        <div className="naming-actions">
          <button className="primary" disabled={busy || !dirty || Boolean(issue)}>
            Save names
          </button>
          <button
            type="button"
            disabled={busy || standard || !scheme}
            onClick={() => {
              setFolder(scheme!.standard_folder);
              setFile(scheme!.standard_file);
              setSaved(false);
            }}
          >
            Use Foxytail default
          </button>
          {saved && <span role="status">Saved</span>}
        </div>
      </form>
    </section>
  );
}
