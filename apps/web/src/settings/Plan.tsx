import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import {
  awaitCheckout,
  importLicence,
  loadPlan,
  message,
  offerLabel,
  planLinks,
  planName,
  refreshPlan,
  restoreLink,
  startCheckout,
  type PlanOffer,
  type PlanState,
} from "@foxytail/features";
import { storeChannel } from "../plan/channel";
import { announcePlan } from "../plan/usePlan";
import { ErrorNotice } from "../ErrorNotice";

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

export function PlanSettings({
  api,
  admin,
  visible,
}: {
  api: Api;
  admin: boolean;
  visible: boolean;
}) {
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const restoring = useRef(false);
  const file = useRef<HTMLInputElement>(null);

  const show = useCallback(
    (next: PlanState) => {
      setPlan(next);
      announcePlan(api, next);
    },
    [api],
  );

  const refresh = useCallback(async () => {
    show(await loadPlan(api, storeChannel));
    if (admin) show(await refreshPlan(api, storeChannel));
  }, [api, admin, show]);

  useEffect(() => {
    if (!visible) return;
    refresh().catch(() => undefined);
    const returned = () => {
      if (!restoring.current) return;
      restoring.current = false;
      refresh().catch((reason) => setError(message(reason)));
    };
    window.addEventListener("focus", returned);
    return () => window.removeEventListener("focus", returned);
  }, [visible, refresh]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  const upgrade = (offer: PlanOffer) =>
    act(async () => {
      const opened = window.open("about:blank", "_blank");
      try {
        const checkout = await startCheckout(api, offer.offer_id, storeChannel);
        if (opened) opened.location.href = checkout.url;
        else window.open(checkout.url, "_blank", "noopener");
        show((await awaitCheckout(api, checkout, storeChannel, wait)).plan);
      } catch (reason) {
        opened?.close();
        throw reason;
      }
    });

  const restore = () =>
    act(async () => {
      const link = await restoreLink(api);
      restoring.current = true;
      window.open(link.url, "_blank", "noopener");
    });

  const upload = (selected: File | undefined) =>
    act(async () => {
      if (!selected) return;
      show(await importLicence(api, await selected.text(), storeChannel));
    }).finally(() => {
      if (file.current) file.current.value = "";
    });

  if (!plan) return null;
  const links = planLinks(plan, storeChannel);
  const free = plan.plan === "free";
  return (
    <section className="settings-section" aria-busy={busy}>
      <h2>Plan</h2>
      <p>{planName(plan.plan)}</p>
      {admin && free && (
        <ul className="rows">
          {plan.offers.map((offer) => (
            <li key={offer.offer_id}>
              <span>{offerLabel(offer)}</span>
              <button disabled={busy} onClick={() => void upgrade(offer)}>
                Upgrade
              </button>
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <div className="actions">
          {plan.linked && (
            <a href={links.manage} target="_blank" rel="noopener noreferrer">
              Manage plan
            </a>
          )}
          {links.cancel && (
            <a href={links.cancel} target="_blank" rel="noopener noreferrer">
              Cancel subscription
            </a>
          )}
          <button disabled={busy} onClick={() => void restore()}>
            Restore purchase
          </button>
          {plan.linked && (
            <>
              <button disabled={busy} onClick={() => file.current?.click()}>
                Import licence file
              </button>
              <input
                ref={file}
                type="file"
                accept=".licence,application/jwt"
                hidden
                onChange={(event) => void upload(event.currentTarget.files?.[0])}
              />
            </>
          )}
        </div>
      )}
      {error && <ErrorNotice message={error} dismiss={() => setError("")} />}
      <nav className="actions" aria-label="Legal">
        {links.legal.map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">
            {link.label}
          </a>
        ))}
      </nav>
    </section>
  );
}
