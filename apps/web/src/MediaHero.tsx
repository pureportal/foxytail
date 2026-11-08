import type { ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import { ArtworkImage } from "./ArtworkImage";
import { useTheme } from "./theme/ThemeProvider";
import "./media-hero.css";

export function MediaHero({
  api,
  artwork,
  square = false,
  fallback,
  children,
}: {
  api: Api;
  artwork?: ArtworkRef | null;
  square?: boolean;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { theme } = useTheme();
  const backdrop = theme.layout.backdrops && artwork?.backdrop_fingerprint;
  return (
    <div className={`media-hero${backdrop ? " media-hero-with-backdrop" : ""}`}>
      {backdrop && (
        <div className="media-hero-backdrop">
          <ArtworkImage api={api} artwork={artwork} variant="backdrop" />
        </div>
      )}
      <div className="entity-hero">
        {(artwork || fallback) && (
          <div className="entity-artwork">
            {artwork ? <ArtworkImage api={api} artwork={artwork} square={square} /> : fallback}
          </div>
        )}
        <div className="entity-copy">{children}</div>
      </div>
    </div>
  );
}
