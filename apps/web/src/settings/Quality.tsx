import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { Reorder, useDragControls } from "motion/react";
import { get_wanted_settings, update_wanted_settings, type Api } from "@foxytail/sdk";
import type {
  FeatureChoice,
  ReleasePreferences,
  VersionChoice,
  Wanted,
  WantedSettings,
} from "@foxytail/contracts";
import {
  fallbackWaits,
  featureDetails,
  movedFeature,
  parseWordList,
  planFeatures,
  resolutionLabel,
  toggledFeature,
  versionCategories,
  versionResolutions,
  wantedListFields,
  withVersion,
  withWanted,
  wordList,
  type VersionCategory,
  type WantedListField,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { UpgradeButton } from "../plan/UpgradeButton";
import { useLocked } from "../plan/usePlan";
import "./quality.css";
import { PageSpinner } from "../Spinner";

function VersionRow({
  label,
  choice,
  inherited,
  change,
}: {
  label: string;
  choice: VersionChoice;
  inherited: boolean | null;
  change: (choice: VersionChoice | null) => void;
}) {
  const custom = inherited !== true;
  return (
    <div className="quality-version" role="group" aria-label={label}>
      <span className="quality-version-name">{label}</span>
      <select
        aria-label={`${label} wanted quality`}
        value={custom ? String(choice.wanted) : ""}
        onChange={(event) =>
          change(event.target.value ? withWanted(choice, Number(event.target.value)) : null)
        }
      >
        {inherited !== null && <option value="">Same as default</option>}
        {versionResolutions.map((resolution) => (
          <option key={resolution} value={resolution}>
            {resolutionLabel(resolution)}
          </option>
        ))}
      </select>
      {custom && (
        <>
          <select
            aria-label={`${label} lowest quality`}
            value={choice.fallback}
            onChange={(event) => change({ ...choice, fallback: Number(event.target.value) })}
          >
            {versionResolutions
              .filter((resolution) => resolution <= choice.wanted)
              .map((resolution) => (
                <option key={resolution} value={resolution}>
                  {resolution === choice.wanted ? "No fallback" : resolutionLabel(resolution)}
                </option>
              ))}
          </select>
          <select
            aria-label={`${label} wait before fallback`}
            value={choice.fallbackAfterHours}
            disabled={choice.fallback === choice.wanted}
            onChange={(event) =>
              change({ ...choice, fallbackAfterHours: Number(event.target.value) })
            }
          >
            {fallbackWaits.map(([hours, name]) => (
              <option key={hours} value={hours}>
                {name}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
}

function FeatureRow({
  choice,
  position,
  count,
  move,
  toggle,
}: {
  choice: FeatureChoice;
  position: number;
  count: number;
  move: (from: number, to: number) => void;
  toggle: (wanted: boolean) => void;
}) {
  const controls = useDragControls();
  const details = featureDetails[choice.feature];
  const step = (event: KeyboardEvent<HTMLButtonElement>) => {
    const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    const target = position + offset;
    if (!offset || target < 0 || target >= count) return;
    event.preventDefault();
    const handle = event.currentTarget;
    move(position, target);
    requestAnimationFrame(() => handle.focus());
  };
  return (
    <Reorder.Item
      value={choice}
      as="li"
      className="quality-feature"
      data-wanted={choice.wanted || undefined}
      dragListener={false}
      dragControls={controls}
    >
      <button
        type="button"
        className="quality-feature-handle"
        aria-label={`Move ${details.label}, position ${position + 1} of ${count}`}
        onPointerDown={(event) => controls.start(event)}
        onKeyDown={step}
      >
        <Icon name="grip" />
      </button>
      <span className="quality-feature-text">
        <strong>{details.label}</strong>
        <span>{details.hint}</span>
      </span>
      <span className="quality-toggle" role="radiogroup" aria-label={details.label}>
        {[true, false].map((value) => (
          <label key={String(value)} data-value={value ? "yes" : "no"}>
            <input
              type="radio"
              name={`feature-${choice.feature}`}
              checked={choice.wanted === value}
              onChange={() => toggle(value)}
            />
            <span>{value ? "Yes" : "No"}</span>
          </label>
        ))}
      </span>
    </Reorder.Item>
  );
}

function Features({
  preferences,
  change,
}: {
  preferences: ReleasePreferences;
  change: (preferences: ReleasePreferences) => void;
}) {
  const move = (from: number, to: number) => change(movedFeature(preferences, from, to));
  return (
    <Reorder.Group
      axis="y"
      as="ol"
      className="quality-features"
      values={preferences.features}
      onReorder={(features) => change({ ...preferences, features })}
    >
      {preferences.features.map((choice, position) => (
        <FeatureRow
          key={choice.feature}
          choice={choice}
          position={position}
          count={preferences.features.length}
          move={move}
          toggle={(value) => change(toggledFeature(preferences, choice.feature, value))}
        />
      ))}
    </Reorder.Group>
  );
}

export function QualitySettings({
  api,
  restricted,
  run,
}: {
  api: Api;
  restricted: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [stored, setStored] = useState<Wanted | null>(null);
  const [draft, setDraft] = useState<WantedSettings | null>(null);
  const [lists, setLists] = useState<Record<WantedListField, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const upgradesLocked = useLocked(api, planFeatures.qualityUpgrades);
  const accept = useCallback((value: Wanted) => {
    setStored(value);
    setDraft(value.settings);
    setLists(
      Object.fromEntries(
        wantedListFields.map(([field]) => [field, wordList(value.settings.preferences[field])]),
      ) as Record<WantedListField, string>,
    );
  }, []);
  useEffect(() => {
    void run(async () => accept(await get_wanted_settings(api)));
  }, [api, run, accept]);
  if (!draft || !lists || !stored) return <PageSpinner label="Loading quality settings" />;
  const preferences: ReleasePreferences = {
    ...draft.preferences,
    ...Object.fromEntries(wantedListFields.map(([field]) => [field, parseWordList(lists[field])])),
  };
  const next: WantedSettings = { ...draft, preferences };
  const dirty = JSON.stringify(next) !== JSON.stringify(stored.settings);
  const edit = (value: WantedSettings) => {
    setSaved(false);
    setDraft(value);
  };
  const versions = draft.versions;
  return (
    <form
      className="settings-section quality-settings"
      aria-label="Quality"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void run(async () => {
          try {
            accept(
              await update_wanted_settings(api, { settings: next, revision: stored.revision }),
            );
            setSaved(true);
          } finally {
            setBusy(false);
          }
        });
      }}
    >
      <h2>Quality</h2>
      <section aria-label="Versions">
        <h3>Versions</h3>
        <div className="quality-versions">
          <div className="quality-version quality-version-head" aria-hidden="true">
            <span />
            <span>Wanted</span>
            <span>Lowest</span>
            <span>Wait for wanted</span>
          </div>
          <VersionRow
            label="Default"
            choice={versions.default}
            inherited={null}
            change={(choice) =>
              choice && edit({ ...draft, versions: { ...versions, default: choice } })
            }
          />
          {versionCategories
            .filter((category) => restricted || !category.restricted)
            .map(({ id, label }: { id: VersionCategory; label: string }) => (
              <VersionRow
                key={id}
                label={label}
                choice={versions[id] ?? versions.default}
                inherited={!versions[id]}
                change={(choice) => edit({ ...draft, versions: withVersion(versions, id, choice) })}
              />
            ))}
        </div>
        <div className="quality-upgrades">
          <span className="quality-feature-text">
            <strong>Upgrade movies and series</strong>
            <span>
              Replaces a movie or episode when a clearly better release appears. The old file is
              deleted.
            </span>
          </span>
          {upgradesLocked && !stored.settings.upgrades ? (
            <UpgradeButton />
          ) : (
            <span
              className="quality-toggle"
              role="radiogroup"
              aria-label="Upgrade movies and series"
            >
              {[true, false].map((value) => (
                <label key={String(value)} data-value={value ? "yes" : "no"}>
                  <input
                    type="radio"
                    name="upgrades"
                    checked={(draft.upgrades ?? false) === value}
                    onChange={() => edit({ ...draft, upgrades: value })}
                  />
                  <span>{value ? "Yes" : "No"}</span>
                </label>
              ))}
            </span>
          )}
        </div>
      </section>
      <section aria-label="Preferences">
        <h3>Preferences</h3>
        <p className="quality-note">Drag to rank. Higher matters more.</p>
        <Features
          preferences={draft.preferences}
          change={(value) => edit({ ...draft, preferences: value })}
        />
      </section>
      <details className="quality-lists">
        <summary>Groups and words</summary>
        <div>
          {wantedListFields.map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                value={lists[field]}
                maxLength={3000}
                onChange={(event) => {
                  setSaved(false);
                  setLists({ ...lists, [field]: event.target.value });
                }}
              />
            </label>
          ))}
          <p className="quality-note">Separate entries with commas.</p>
        </div>
      </details>
      <div className="quality-actions">
        <button className="primary" disabled={busy || !dirty}>
          Save
        </button>
        {dirty && (
          <button type="button" disabled={busy} onClick={() => accept(stored)}>
            Discard changes
          </button>
        )}
        {saved && !dirty && <span role="status">Saved</span>}
      </div>
    </form>
  );
}
