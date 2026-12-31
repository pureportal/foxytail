import { useEffect, useState, type ReactNode } from "react";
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
  children,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  filter: FranchiseFilter;
  open: (id: string) => void;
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
      )}
      {children}
    </>
  );
}
