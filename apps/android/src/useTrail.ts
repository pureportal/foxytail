import { useCallback, useState } from "react";
import type { NativeTab } from "./Navigation";

type Destination = {
  tab: NativeTab;
  title: string | null;
  franchises: boolean;
  franchise: string | null;
  person: string | null;
  collection: string | null;
  focusViewTabs: boolean;
};

export type Place = Destination & { id: number; returned: boolean };

let places = 0;

function place(tab: NativeTab, details: Partial<Destination> = {}): Place {
  return {
    id: ++places,
    tab,
    title: null,
    franchises: false,
    franchise: null,
    person: null,
    collection: null,
    focusViewTabs: false,
    returned: false,
    ...details,
  };
}

export function useTrail() {
  const [trail, setTrail] = useState<Place[]>(() => [place("home")]);
  const start = useCallback((tab: NativeTab, details?: Partial<Destination>) => {
    setTrail([place(tab, details)]);
  }, []);
  const visit = useCallback((tab: NativeTab, details: Partial<Destination>) => {
    const next = place(tab, details);
    setTrail((current) => [...current, next]);
  }, []);
  const back = useCallback(() => {
    setTrail((current) =>
      current.length > 1
        ? [...current.slice(0, -2), { ...current.at(-2)!, returned: true }]
        : current,
    );
  }, []);
  const chooseFranchise = useCallback((franchise: string | null) => {
    setTrail((current) => [...current.slice(0, -1), { ...current.at(-1)!, franchise }]);
  }, []);
  const closeTitles = useCallback(() => {
    setTrail((current) => {
      const last = current.at(-1)!;
      if (current.length === 1 && !last.title && !last.franchise && !last.person) return current;
      return [{ ...last, title: null, franchise: null, person: null }];
    });
  }, []);
  return {
    trail,
    current: trail.at(-1)!,
    start,
    visit,
    back,
    chooseFranchise,
    closeTitles,
  };
}
