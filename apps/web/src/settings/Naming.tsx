import { useCallback, useEffect, useRef, useState } from "react";
import {
  get_naming_settings,
  preview_naming_scheme,
  update_naming_scheme,
  type Api,
} from "@foxytail/sdk";
import type { NamingPreview, NamingScheme, NamingSettings as Settings } from "@foxytail/contracts";
import { message, namingKindLabels, namingProblemText, withNamingToken } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { FormStatus } from "../FormStatus";
import { PageSpinner } from "../Spinner";
import "./naming.css";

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
    const value = await get_naming_settings(api);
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
      void preview_naming_scheme(api, { kind }, { folder, file })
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
    Boolean(scheme) && folder === scheme!.standardFolder && file === scheme!.standardFile;
  const issue = preview?.problem;
  function insert(token: string) {
    const field = focused.current;
    const input = inputs.current[field];
    const value = field === "folder" ? folder : file;
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? value.length;
    const next = withNamingToken(value, start, end, token);
    (field === "folder" ? setFolder : setFile)(next.value);
    setSaved(false);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(next.cursor, next.cursor);
    });
  }
  function save() {
    setBusy(true);
    void run(async () => {
      try {
        await update_naming_scheme(api, { kind }, { folder, file });
        await load();
        setSaved(true);
      } finally {
        setBusy(false);
      }
    });
  }
  if (!settings) return <PageSpinner label="Loading naming settings" />;
  const tokens = settings.tokens.filter((token) => kind !== "movie" || !token.episodic);
  return (
    <section className="settings-section" aria-label="Folder and file names">
      <div className="section-heading">
        <h2>Folder and file names</h2>
      </div>
      <div className="view-tabs naming-kinds" role="group" aria-label="Library type">
        {Object.entries(namingKindLabels).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-current={kind === value ? "page" : undefined}
            onClick={() => {
              setKind(value);
              setPreview(null);
              adopt(settings.schemes.find((entry) => entry.kind === value));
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
        <div className="naming-notes">
          <p className="naming-hint" data-shown={!issue || undefined}>
            Text inside &lt; &gt; disappears when a token in it has no value. Use / in the file name
            to add a subfolder.
          </p>
          {issue && (
            <p className="naming-problem" data-shown role="alert">
              {namingProblemText[issue.code]?.(issue.detail) ?? issue.code}
            </p>
          )}
        </div>
        {problem && <ErrorNotice message={problem} />}
        <div className="naming-actions">
          <button className="primary" disabled={busy || !dirty || Boolean(issue)}>
            Save names
          </button>
          <button
            type="button"
            disabled={busy || standard || !scheme}
            onClick={() => {
              setFolder(scheme!.standardFolder);
              setFile(scheme!.standardFile);
              setSaved(false);
            }}
          >
            Use Foxytail default
          </button>
          <FormStatus shown={saved}>Saved</FormStatus>
        </div>
        {preview && preview.samples.length > 0 && (
          <ul className="naming-preview" aria-label="Preview">
            {preview.samples.map((sample) => (
              <li key={sample.path}>{sample.path}</li>
            ))}
          </ul>
        )}
      </form>
    </section>
  );
}
