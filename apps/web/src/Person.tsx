import { useEffect, useState } from "react";
import { get_person, type Api } from "@foxytail/sdk";
import type { PersonDetail } from "@foxytail/contracts";
import { initials, titlePosterIcons, type TitleTarget } from "@foxytail/features";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { MediaPoster } from "./MediaPoster";
import type { ReturnTo } from "./routes";
import "./person.css";

export function Person({
  api,
  name,
  run,
  back,
  openTitle,
}: {
  api: Api;
  name: string;
  run: (work: () => Promise<void>) => Promise<void>;
  back: ReturnTo;
  openTitle: (target: TitleTarget) => void;
}) {
  const [person, setPerson] = useState<PersonDetail | null>(null);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const found = await get_person(api, { name });
      if (current) setPerson(found);
    });
    return () => {
      current = false;
    };
  }, [api, name, run]);
  return (
    <section className="person-page" aria-labelledby="person-name">
      <button type="button" className="media-back button-with-icon" onClick={back.action}>
        <Icon name="back" />
        {back.label}
      </button>
      <div className="person-heading">
        <span className="person-photo" aria-hidden="true">
          {initials(name)}
          {person?.profile && (
            <DiscoverImageView
              api={api}
              file={person.profile}
              size="w342"
              className="person-photo-image"
            />
          )}
        </span>
        <h1 id="person-name">{person?.name ?? name}</h1>
      </div>
      {person === null ? (
        <MediaGridSkeleton count={8} />
      ) : (
        <ul className="media-grid" aria-label="Titles">
          {person.titles.map((title) => (
            <MediaPoster
              key={`${title.type}:${title.id}`}
              api={api}
              id={title.id}
              title={title.title}
              artwork={title.artwork}
              icon={titlePosterIcons[title.type]}
              watched={title.watched}
              disabled={false}
              onOpen={() => openTitle({ type: title.type, id: title.id })}
            >
              <span>{[title.year, title.role].filter(Boolean).join(" · ")}</span>
            </MediaPoster>
          ))}
        </ul>
      )}
    </section>
  );
}
