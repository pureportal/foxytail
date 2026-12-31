import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import type { TitleLanguages } from "@foxytail/contracts";
import { rememberedLanguages } from "@foxytail/features";
import {
  get_movie_languages,
  forget_movie_languages,
  get_series_languages,
  forget_series_languages,
  type Api,
} from "@foxytail/sdk";
import { Icon } from "./Icon";

export const languageChoiceEvent = "foxytail:language-choice";

export function RememberedLanguages({
  api,
  title,
  onError,
  children,
}: {
  api: Api;
  title: { kind: "movie" | "series"; id: string };
  onError: (error: unknown) => void;
  children?: ReactNode;
}) {
  const [languages, setLanguages] = useState<TitleLanguages | null>();
  const failed = useEffectEvent(onError);
  useEffect(() => {
    let active = true;
    const load = () =>
      (title.kind === "movie"
        ? get_movie_languages(api, { id: title.id })
        : get_series_languages(api, { id: title.id })
      ).then(
        (loaded) => {
          if (active) setLanguages(loaded);
        },
        (error) => {
          if (active) setLanguages(null);
          failed(error);
        },
      );
    void load();
    window.addEventListener(languageChoiceEvent, load);
    return () => {
      active = false;
      window.removeEventListener(languageChoiceEvent, load);
    };
  }, [api, title.kind, title.id]);
  const summary = languages && rememberedLanguages(languages);
  async function forget() {
    await (title.kind === "movie"
      ? forget_movie_languages(api, { id: title.id })
      : forget_series_languages(api, { id: title.id }));
    setLanguages(null);
  }
  return (
    <div className="media-notes">
      {summary && (
        <p className="remembered-languages">
          <span>{summary}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Forget language choice"
            title="Forget language choice"
            onClick={() => void forget().catch(onError)}
          >
            <Icon name="close" />
          </button>
        </p>
      )}
      {languages !== undefined && children}
    </div>
  );
}
