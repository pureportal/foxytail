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
import { PageSpinner } from "../Spinner";
import "./setting-row.css";
import "./plan.css";

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

export function PlanSettings({
  api,
  admin,
  visible,
  run,
}: {
  api: Api;
  admin: boolean;
  visible: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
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

  const load = useCallback(async () => show(await loadPlan(api, storeChannel)), [api, show]);
  const renew = useCallback(async () => {
    if (admin) show(await refreshPlan(api, storeChannel));
  }, [api, admin, show]);

  useEffect(() => {
    if (!visible) return;
    void run(load).then(() => renew().catch(() => undefined));
    const returned = () => {
      if (!restoring.current) return;
      restoring.current = false;
      load()
        .then(renew)
        .catch((reason) => setError(message(reason)));
    };
    window.addEventListener("focus", returned);
    return () => window.removeEventListener("focus", returned);
  }, [visible, run, load, renew]);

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
        const checkout = await startCheckout(api, offer.offerId, storeChannel);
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

  if (!plan) return <PageSpinner label="Loading plan" />;
  const links = planLinks(plan, storeChannel);
  const free = plan.plan === "free";
  return (
    <div className="settings-list" aria-busy={busy}>
      <section className="settings-section">
        <div className="settings-heading">
          <h3>{planName(plan.plan)}</h3>
          {admin && plan.linked && (
            <a href={links.manage} target="_blank" rel="noopener noreferrer">
              Manage plan
            </a>
          )}
        </div>
        {admin && free && plan.offers.length > 0 && (
          <ul className="setting-rows">
            {plan.offers.map((offer) => (
              <li key={offer.offerId} className="setting-row">
                <div className="setting-row-text">
                  <strong>{offerLabel(offer)}</strong>
                </div>
                <div className="setting-row-control">
                  <button className="primary" disabled={busy} onClick={() => void upgrade(offer)}>
                    Upgrade
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {admin && (
          <div className="form-actions">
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
            {links.cancel && (
              <a href={links.cancel} target="_blank" rel="noopener noreferrer">
                Cancel subscription
              </a>
            )}
          </div>
        )}
      </section>
      {error && <ErrorNotice message={error} dismiss={() => setError("")} />}
      <nav className="plan-legal" aria-label="Legal">
        {links.legal.map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">
            {link.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
