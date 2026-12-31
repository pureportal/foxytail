import type { ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import { ArtworkImage } from "./ArtworkImage";
import { useTheme } from "./theme/ThemeProvider";
import "./media-hero.css";

export function HeroLayout({
  backdrop,
  cover,
  children,
}: {
  backdrop?: ReactNode;
  cover?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`media-hero${backdrop ? " media-hero-with-backdrop" : ""}`}>
      {backdrop && <div className="media-hero-backdrop">{backdrop}</div>}
      <div className="entity-hero">
        {cover && <div className="entity-artwork">{cover}</div>}
        <div className="entity-copy">{children}</div>
      </div>
    </div>
  );
}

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
  const backdrop = theme.layout.backdrops && artwork?.backdropFingerprint;
  return (
    <HeroLayout
      backdrop={backdrop && <ArtworkImage api={api} artwork={artwork} variant="backdrop" />}
      cover={artwork ? <ArtworkImage api={api} artwork={artwork} square={square} /> : fallback}
    >
      {children}
    </HeroLayout>
  );
}
