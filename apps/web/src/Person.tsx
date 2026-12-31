import { useEffect, useState } from "react";
import type { Identity } from "@foxytail/contracts";
import {
  initials,
  loadPerson,
  titlePosterIcons,
  type DiscoverKind,
  type PersonProfile,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { DiscoverImageView } from "./DiscoverPoster";
import { ExpandableText } from "./ExpandableText";
import { Icon } from "./Icon";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { MediaPoster } from "./MediaPoster";
import { DiscoverCard } from "./discover/DiscoverCard";
import { useDiscoverActions, type DiscoverNavigation } from "./discover/useDiscoverActions";
import type { ReturnTo } from "./routes";
import "./discover.css";
import "./person.css";

export function Person({
  api,
  identity,
  name,
  run,
  back,
  ...navigation
}: DiscoverNavigation & {
  api: Api;
  identity: Identity;
  name: string;
  run: (work: () => Promise<void>) => Promise<void>;
  back: ReturnTo;
}) {
  const [person, setPerson] = useState<PersonProfile | null>(null);
  const { browsing } = useDiscoverActions({
    api,
    identity,
    run,
    ...navigation,
  });
  const { child } = identity;
  useEffect(() => {
    let current = true;
    void run(async () => {
      const found = await loadPerson(api, name, { child });
      if (!current) return;
      setPerson(found);
      if (found.failure) throw found.failure;
    });
    return () => {
      current = false;
    };
  }, [api, name, run, child]);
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
        <div className="person-about">
          <h1 id="person-name">{person?.name ?? name}</h1>
          {person ? (
            <>
              {person.life && <p className="person-life">{person.life}</p>}
              {person.biography && <ExpandableText text={person.biography} />}
            </>
          ) : (
            !child && <div className="person-about-pending skeleton" aria-hidden="true" />
          )}
        </div>
      </div>
      {person === null && <MediaGridSkeleton count={8} />}
      {person !== null && person.owned.length > 0 && (
        <section aria-labelledby="person-owned">
          <h2 id="person-owned">In your library</h2>
          <ul className="media-grid">
            {person.owned.map((title) => (
              <MediaPoster
                key={`${title.type}:${title.id}`}
                api={api}
                id={title.id}
                title={title.title}
                artwork={title.artwork}
                icon={titlePosterIcons[title.type]}
                watched={title.watched}
                disabled={false}
                onOpen={() => navigation.openTitle({ type: title.type, id: title.id })}
              >
                <span>{[title.year, title.role].filter(Boolean).join(" · ")}</span>
              </MediaPoster>
            ))}
          </ul>
        </section>
      )}
      {person !== null && person.others.length > 0 && (
        <section aria-labelledby="person-others">
          <h2 id="person-others">{person.owned.length > 0 ? "More titles" : "Known for"}</h2>
          <ul className="discover-grid">
            {person.others.map((item) => {
              const target = {
                kind: item.kind as DiscoverKind,
                item,
                integration: person.integration,
              };
              return (
                <DiscoverCard
                  key={`${item.entity}:${item.id}`}
                  api={api}
                  kind={target.kind}
                  item={item}
                  child={child}
                  followed={browsing.followed}
                  onOpen={() => browsing.open(target)}
                  onAction={(key) => browsing.act(key, target)}
                />
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
}
