import { useEffect, useState } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { FranchiseSummary } from "@foxytail/contracts";
import { loadFranchises, type FranchiseFilter } from "@foxytail/features";
import { FranchiseCard, franchiseCardWidth } from "./Franchises";
import { TitleSection } from "./TitleDetails";

export function TitleFranchises({
  api,
  run,
  filter,
  open,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  filter: FranchiseFilter;
  open: (id: string) => void;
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
    <TitleSection title="Franchises">
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -6 }}>
        {franchises.map((franchise) => (
          <FranchiseCard
            key={franchise.id}
            api={api}
            franchise={franchise}
            width={franchiseCardWidth}
            open={() => open(franchise.id)}
          />
        ))}
      </View>
    </TitleSection>
  );
}
