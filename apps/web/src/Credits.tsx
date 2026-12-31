import { useEffect, useState } from "react";
import { allPages, list_metadata_credits, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { providerCredits } from "@foxytail/features";

export function Credits({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [credits, setCredits] = useState<components["schemas"]["Manifest"][]>([]);
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const credits = await allPages((query) => list_metadata_credits(api, query));
      if (!disposed) setCredits(credits);
    });
    return () => {
      disposed = true;
    };
  }, [api, run]);
  if (!credits.length) return null;
  return (
    <section>
      <h2>Credits</h2>
      {credits.map((credit) => {
        const provider = providerCredits[credit.provider];
        if (!provider) return null;
        return (
          <div key={credit.provider}>
            <a href={provider.url} target="_blank" rel="noreferrer">
              {credit.provider === "tmdb" ? (
                <img src="/tmdb.svg" width={64} height={8} alt="TMDB" />
              ) : (
                provider.name
              )}
            </a>
            {credit.attribution !== provider.name && <p>{credit.attribution}</p>}
            <a href={provider.terms} target="_blank" rel="noreferrer">
              {provider.name} terms
            </a>
          </div>
        );
      })}
    </section>
  );
}
