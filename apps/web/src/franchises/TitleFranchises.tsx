import { useEffect, useState } from "react";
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
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  filter: FranchiseFilter;
  onOpen: (id: string) => void;
}) {
  const [franchises, setFranchises] = useState<FranchiseSummary[]>([]);
  const key = filter.movie_id ?? filter.series_id;
  useEffect(() => {
    let active = true;
    setFranchises([]);
    void run(async () => {
      const loaded = await loadFranchises(api, filter);
      if (active) setFranchises(loaded);
    });
    return () => {
      active = false;
    };
  }, [api, run, key]);
  if (!franchises.length) return null;
  return (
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
          />
        ))}
      </ul>
    </section>
  );
}
