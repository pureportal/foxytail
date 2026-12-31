import { useEffect, useState, type ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import type { FranchiseSummary } from "@foxytail/contracts";
import { loadFranchises, type FranchiseFilter } from "@foxytail/features";
import { FranchiseCard } from "./Franchises";
import "./franchises.css";

export function TitleFranchises({
  api,
  run,
  filter,
  onOpen,
  onPlay,
  children,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  filter: FranchiseFilter;
  onOpen: (id: string) => void;
  onPlay: (id: string) => void;
  children: ReactNode;
}) {
  const [franchises, setFranchises] = useState<FranchiseSummary[] | null>(null);
  const key = filter.movieId ?? filter.seriesId;
  useEffect(() => {
    let active = true;
    let loaded: FranchiseSummary[] = [];
    setFranchises(null);
    void run(async () => {
      loaded = await loadFranchises(api, filter);
    }).then(() => active && setFranchises(loaded));
    return () => {
      active = false;
    };
  }, [api, run, key]);
  if (!franchises) return null;
  return (
    <>
      {franchises.length > 0 && (
        <section className="title-section" aria-labelledby="title-franchises">
          <h2 id="title-franchises">Franchises</h2>
          <ul className="franchise-grid" aria-label="Franchises">
            {franchises.map((franchise) => (
              <FranchiseCard
                key={franchise.id}
                api={api}
                franchise={franchise}
                disabled={false}
                onOpen={() => onOpen(franchise.id)}
                onPlay={() => onPlay(franchise.id)}
              />
            ))}
          </ul>
        </section>
      )}
      {children}
    </>
  );
}
