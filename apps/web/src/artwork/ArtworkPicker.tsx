import { useEffect, useRef, useState, type DragEvent } from "react";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import {
  candidateLanguages,
  chooseArtworkImage,
  filterCandidates,
  languageName,
  loadArtworkCandidates,
  removeArtworkImage,
  uploadArtworkImage,
  type ArtworkCandidates,
  type ArtworkSource,
  type ArtworkVariant,
} from "@foxytail/features";
import { ArtworkImage } from "../ArtworkImage";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import "./artwork-picker.css";

const variantLabels: Record<ArtworkVariant, string> = { poster: "Poster", backdrop: "Backdrop" };

function Slot({
  api,
  variant,
  label,
  artwork,
  square,
  busy,
  disabled,
  browsing,
  gallery,
  onBrowse,
  onUpload,
  onRemove,
}: {
  api: Api;
  variant: ArtworkVariant;
  label: string;
  artwork: ArtworkRef | null;
  square: boolean;
  busy: boolean;
  disabled: boolean;
  browsing: boolean;
  gallery: boolean;
  onBrowse: () => void;
  onUpload: (file: File) => void;
  onRemove?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const shown = variant === "backdrop" ? artwork?.backdrop_fingerprint : artwork?.fingerprint;
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !disabled) onUpload(file);
  };
  return (
    <section
      className="artwork-slot"
      data-variant={variant}
      data-square={square || undefined}
      data-dragging={dragging || undefined}
      aria-label={label}
      aria-busy={busy}
      onDragOver={(event) => {
        if (disabled || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <div className="artwork-slot-preview">
        {shown && artwork ? (
          <ArtworkImage key={shown} api={api} artwork={artwork} square={square} variant={variant} />
        ) : (
          <Icon name={variant === "backdrop" ? "movies" : "palette"} />
        )}
        {busy && (
          <span className="artwork-slot-busy">
            <Spinner />
          </span>
        )}
      </div>
      <div className="artwork-slot-actions">
        <strong>{label}</strong>
        {gallery && (
          <button
            type="button"
            className="button-with-icon"
            aria-pressed={browsing}
            disabled={disabled}
            onClick={onBrowse}
          >
            <Icon name="discover" />
            Browse
          </button>
        )}
        <button
          type="button"
          className="button-with-icon"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <Icon name="upload" />
          Upload
        </button>
        {onRemove && shown && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove ${label.toLowerCase()}`}
            disabled={disabled}
            onClick={onRemove}
          >
            <Icon name="trash" />
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          aria-label={`Upload ${label.toLowerCase()}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onUpload(file);
          }}
        />
      </div>
    </section>
  );
}

function Gallery({
  api,
  variant,
  candidates,
  choosing,
  disabled,
  onChoose,
}: {
  api: Api;
  variant: ArtworkVariant;
  candidates: ArtworkCandidates;
  choosing: string | null;
  disabled: boolean;
  onChoose: (file: string) => void;
}) {
  const all = variant === "poster" ? candidates.posters : candidates.backdrops;
  const languages = candidateLanguages(all);
  const preferred = navigator.language.slice(0, 2).toLowerCase();
  const [language, setLanguage] = useState<string | null>(null);
  const shown = filterCandidates(all, language);
  if (!all.length)
    return <p className="muted artwork-gallery-empty">No {variant}s from the provider</p>;
  return (
    <div className="artwork-gallery" data-variant={variant}>
      {languages.length > 1 && (
        <div className="chip-row" role="group" aria-label="Image language">
          <button type="button" aria-pressed={language === null} onClick={() => setLanguage(null)}>
            All
          </button>
          {[...languages]
            .sort((left, right) => Number(right === preferred) - Number(left === preferred))
            .map((code) => (
              <button
                key={code || "none"}
                type="button"
                aria-pressed={language === code}
                onClick={() => setLanguage(code)}
              >
                {code ? languageName(code) || code.toUpperCase() : "No text"}
              </button>
            ))}
        </div>
      )}
      <ul aria-label={`${variantLabels[variant]} choices`}>
        {shown.map((candidate) => (
          <li key={candidate.file}>
            <button
              type="button"
              aria-label={`Use ${variant} ${candidate.width}×${candidate.height}${candidate.language ? ` (${languageName(candidate.language) || candidate.language})` : ""}`}
              disabled={disabled}
              onClick={() => onChoose(candidate.file)}
            >
              <DiscoverImageView
                api={api}
                file={candidate.file}
                size={variant === "poster" ? "w342" : "w780"}
                className="artwork-gallery-image"
              />
              <span className="artwork-gallery-meta">
                {candidate.width}×{candidate.height}
                {candidate.language && <span>{candidate.language.toUpperCase()}</span>}
              </span>
              {choosing === candidate.file && (
                <span className="artwork-slot-busy">
                  <Spinner />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ArtworkPicker({
  api,
  kind,
  id,
  artwork,
  source,
  square,
  disabled,
  run,
  onChange,
}: {
  api: Api;
  kind: ArtworkKind;
  id: string;
  artwork: ArtworkRef | null;
  source: ArtworkSource | null;
  square: boolean;
  disabled: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef) => Promise<void>;
}) {
  const [browsing, setBrowsing] = useState<ArtworkVariant | null>(null);
  const [candidates, setCandidates] = useState<ArtworkCandidates | null>(null);
  const [busy, setBusy] = useState<ArtworkVariant | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const sourceKey = source ? `${source.integration_id}:${source.reference.id}` : "";
  useEffect(() => {
    setCandidates(null);
    setBrowsing(null);
  }, [sourceKey]);
  const locked = disabled || busy !== null;
  const change = (variant: ArtworkVariant, work: () => Promise<ArtworkRef>, file?: string) =>
    void run(async () => {
      setBusy(variant);
      setChoosing(file ?? null);
      try {
        await onChange(await work());
      } finally {
        setBusy(null);
        setChoosing(null);
      }
    });
  const browse = (variant: ArtworkVariant) => {
    if (browsing === variant) {
      setBrowsing(null);
      return;
    }
    setBrowsing(variant);
    if (!candidates && source)
      void run(async () => setCandidates(await loadArtworkCandidates(api, kind, id, source)));
  };
  const variants: ArtworkVariant[] = square ? ["poster"] : ["poster", "backdrop"];
  return (
    <div className="artwork-picker">
      <div className="artwork-slots" data-square={square || undefined}>
        {variants.map((variant) => (
          <Slot
            key={variant}
            api={api}
            variant={variant}
            label={square ? "Cover" : variantLabels[variant]}
            artwork={artwork}
            square={square}
            busy={busy === variant}
            disabled={locked || (variant === "backdrop" && !artwork)}
            browsing={browsing === variant}
            gallery={Boolean(source)}
            onBrowse={() => browse(variant)}
            onUpload={(file) =>
              change(variant, () => uploadArtworkImage(api, kind, id, variant, file))
            }
            onRemove={
              variant === "backdrop"
                ? () => change(variant, () => removeArtworkImage(api, kind, id))
                : undefined
            }
          />
        ))}
      </div>
      {browsing && source && (
        <div className="artwork-browser">
          <div className="artwork-browser-heading">
            <h3>{square ? "Covers" : `${variantLabels[browsing]}s`}</h3>
            <button
              type="button"
              className="icon-button"
              aria-label="Close gallery"
              onClick={() => setBrowsing(null)}
            >
              <Icon name="close" />
            </button>
          </div>
          {candidates ? (
            <Gallery
              key={browsing}
              api={api}
              variant={browsing}
              candidates={candidates}
              choosing={choosing}
              disabled={locked}
              onChoose={(file) =>
                change(
                  browsing,
                  () => chooseArtworkImage(api, kind, id, browsing, source, file),
                  file,
                )
              }
            />
          ) : (
            <Spinner label="Loading images" />
          )}
        </div>
      )}
    </div>
  );
}
