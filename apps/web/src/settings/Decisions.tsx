import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type {
  DecisionProfile,
  PackPreference,
  Preference,
  QualityTier,
  ReleasePolicy,
} from "@foxytail/contracts";
import {
  acceptedResolutions,
  audioLanguages,
  packPreferences,
  parseWordList,
  preferenceCategories,
  preferenceLevels,
  preferenceOf,
  profileSummary,
  qualityTierLabels,
  withPreference,
  wordList,
  type PreferenceCategory,
} from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { Disclosure } from "../Disclosure";
import { Icon } from "../Icon";
import { DecisionRules } from "./DecisionRules";
import { DecisionTester } from "./DecisionTester";
import "./decisions.css";

const editorTabs = [
  "Quality",
  "Language",
  "Preferences",
  "Automation",
  "Groups and words",
  "Rules",
] as const;

type Draft = {
  id: string | null;
  name: string;
  policy: ReleasePolicy;
  is_default: boolean;
  revision: number | null;
};

function draftOf(profile: DecisionProfile): Draft {
  return {
    id: profile.id,
    name: profile.name,
    policy: profile.policy,
    is_default: profile.is_default,
    revision: profile.revision,
  };
}

function PreferenceRow({
  category,
  option,
  policy,
  change,
}: {
  category: PreferenceCategory;
  option: PreferenceCategory["options"][number];
  policy: ReleasePolicy;
  change: (policy: ReleasePolicy) => void;
}) {
  const value = preferenceOf(policy, category, option.id);
  const levels = preferenceLevels.filter(
    (level) => !option.levels || option.levels.includes(level.id),
  );
  return (
    <div className="preference-row">
      <span id={`preference-${category.key}-${option.id}`}>{option.label}</span>
      <div
        role="radiogroup"
        aria-labelledby={`preference-${category.key}-${option.id}`}
        className="preference-control"
      >
        {levels.map((level) => (
          <label key={level.id} data-level={level.id}>
            <input
              type="radio"
              name={`${category.key}-${option.id}`}
              checked={value === level.id}
              onChange={() =>
                change(withPreference(policy, category, option.id, level.id as Preference))
              }
            />
            <span>{level.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function optionalNumber(value: string) {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function LanguageChips({
  label,
  selected,
  change,
}: {
  label: string;
  selected: string[];
  change: (selected: string[]) => void;
}) {
  return (
    <fieldset className="decision-chips">
      <legend>{label}</legend>
      <div>
        {audioLanguages.map(([code, name]) => (
          <label key={code} className="decision-chip">
            <input
              type="checkbox"
              checked={selected.includes(code)}
              onChange={(event) =>
                change(
                  event.target.checked
                    ? [...selected, code]
                    : selected.filter((entry) => entry !== code),
                )
              }
            />
            <span>{name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ProfileEditor({ draft, change }: { draft: Draft; change: (draft: Draft) => void }) {
  const [tab, setTab] = useState<(typeof editorTabs)[number]>("Quality");
  const { policy } = draft;
  const set = (value: Partial<ReleasePolicy>) =>
    change({ ...draft, policy: { ...policy, ...value } });
  const target = policy.target_resolution
    ? String(policy.target_resolution)
    : policy.match_library_resolution
      ? "library"
      : "";
  const requiredLanguages = (policy.language ?? "")
    .split(",")
    .map((code) => code.trim())
    .filter(Boolean);
  return (
    <div className="decision-editor">
      <div className="decision-fields decision-identity">
        <label>
          Name
          <input
            required
            maxLength={80}
            value={draft.name}
            onChange={(event) => change({ ...draft, name: event.target.value })}
          />
        </label>
        <label className="decision-checkbox">
          <input
            type="checkbox"
            checked={draft.is_default}
            onChange={(event) => change({ ...draft, is_default: event.target.checked })}
          />
          Default profile
        </label>
      </div>
      <div className="view-tabs decision-tabs" role="group" aria-label="Profile sections">
        {editorTabs.map((name) => (
          <button
            key={name}
            type="button"
            aria-current={tab === name ? "page" : undefined}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <section aria-label="Quality" hidden={tab !== "Quality"}>
        <div className="decision-fields">
          <label>
            Priority
            <select
              value={policy.tier ?? "balanced"}
              onChange={(event) => set({ tier: event.target.value as QualityTier })}
            >
              {Object.entries(qualityTierLabels).map(([tier, label]) => (
                <option key={tier} value={tier}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Target resolution
            <select
              value={target}
              onChange={(event) => {
                const value = event.target.value;
                set({
                  target_resolution: value && value !== "library" ? Number(value) : null,
                  match_library_resolution: value === "library",
                });
              }}
            >
              <option value="library">Match the library</option>
              <option value="2160">4K</option>
              <option value="1080">1080p</option>
              <option value="720">720p</option>
              <option value="">Any</option>
            </select>
          </label>
        </div>
        <fieldset className="decision-chips">
          <legend>Only accept</legend>
          <div>
            {acceptedResolutions.map(([value, label]) => (
              <label key={value} className="decision-chip">
                <input
                  type="checkbox"
                  checked={(policy.accepted_resolutions ?? []).includes(value)}
                  onChange={(event) => {
                    const current = policy.accepted_resolutions ?? [];
                    set({
                      accepted_resolutions: event.target.checked
                        ? [...current, value]
                        : current.filter((entry) => entry !== value),
                    });
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="decision-fields">
          <label>
            Minimum GB per hour
            <input
              type="number"
              min={0}
              step={0.1}
              value={policy.min_gb_per_hour ?? ""}
              onChange={(event) => set({ min_gb_per_hour: optionalNumber(event.target.value) })}
            />
          </label>
          <label>
            Maximum GB per hour
            <input
              type="number"
              min={0}
              step={0.1}
              value={policy.max_gb_per_hour ?? ""}
              onChange={(event) => set({ max_gb_per_hour: optionalNumber(event.target.value) })}
            />
          </label>
        </div>
      </section>
      <section aria-label="Language" hidden={tab !== "Language"}>
        <LanguageChips
          label="Must include"
          selected={requiredLanguages}
          change={(selected) => set({ language: selected.length ? selected.join(",") : null })}
        />
        <LanguageChips
          label="Better with"
          selected={policy.preferred_languages ?? []}
          change={(selected) => set({ preferred_languages: selected })}
        />
      </section>
      <section aria-label="Preferences" hidden={tab !== "Preferences"}>
        {preferenceCategories.map((category) => {
          const changed = Object.keys(policy.preferences?.[category.key] ?? {}).length;
          const label = changed ? `${category.label} (${changed} changed)` : category.label;
          return (
            <Disclosure key={category.key} label={label} expandedLabel={label}>
              <div className="preference-list">
                {category.options.map((option) => (
                  <PreferenceRow
                    key={option.id}
                    category={category}
                    option={option}
                    policy={policy}
                    change={(next) => change({ ...draft, policy: next })}
                  />
                ))}
              </div>
            </Disclosure>
          );
        })}
      </section>
      <section aria-label="Automation" hidden={tab !== "Automation"}>
        <div className="decision-fields">
          <label>
            When several episodes are missing
            <select
              value={policy.packs ?? "automatic"}
              onChange={(event) => set({ packs: event.target.value as PackPreference })}
            >
              {packPreferences.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="decision-fields">
          <label>
            Minimum score
            <input
              type="number"
              step={10}
              value={policy.minimum_score ?? ""}
              onChange={(event) => set({ minimum_score: optionalNumber(event.target.value) })}
            />
          </label>
          <label>
            Wait for something better (hours)
            <input
              type="number"
              min={0}
              max={720}
              value={policy.wait_hours ?? 0}
              onChange={(event) => set({ wait_hours: Number(event.target.value) || 0 })}
            />
          </label>
          {(policy.wait_hours ?? 0) > 0 && (
            <label>
              Don't wait at score
              <input
                type="number"
                step={10}
                value={policy.wait_bypass_score ?? ""}
                onChange={(event) => set({ wait_bypass_score: optionalNumber(event.target.value) })}
              />
            </label>
          )}
          <label className="decision-checkbox">
            <input
              type="checkbox"
              checked={policy.confirm_downloads ?? false}
              onChange={(event) => set({ confirm_downloads: event.target.checked })}
            />
            Ask before downloading
          </label>
        </div>
      </section>
      <section aria-label="Groups and words" hidden={tab !== "Groups and words"}>
        <div className="decision-fields">
          {(
            [
              ["preferred_groups", "Preferred groups"],
              ["blocked_groups", "Blocked groups"],
              ["required_words", "Required words"],
              ["excluded_words", "Excluded words"],
            ] as const
          ).map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                defaultValue={wordList(policy[field])}
                key={`${draft.id}:${field}`}
                spellCheck={false}
                placeholder="Separate with commas"
                onChange={(event) => set({ [field]: parseWordList(event.target.value) })}
              />
            </label>
          ))}
        </div>
      </section>
      <section aria-label="Rules" hidden={tab !== "Rules"}>
        <DecisionRules rules={policy.rules ?? []} change={(rules) => set({ rules })} />
      </section>
    </div>
  );
}

export function DecisionSettings({
  api,
  run,
  onChanged,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  onChanged: () => void;
}) {
  const confirm = useConfirm();
  const [profiles, setProfiles] = useState<DecisionProfile[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (select?: string) => {
      const list = await api.request<DecisionProfile[]>("/api/v1/decision-profiles");
      setProfiles(list);
      setDraft((current) => {
        const wanted = select ?? current?.id;
        const chosen = list.find((profile) => profile.id === wanted) ?? list[0];
        return chosen ? draftOf(chosen) : null;
      });
    },
    [api],
  );
  useEffect(() => {
    void run(() => load());
  }, [run, load]);
  const stored = profiles.find((profile) => profile.id === draft?.id);
  const dirty =
    Boolean(draft) && (!stored || JSON.stringify(draftOf(stored)) !== JSON.stringify(draft));
  async function discard() {
    return !dirty || (await confirm("Your unsaved changes will be discarded.", "Discard changes"));
  }
  function choose(next: Draft) {
    void run(async () => {
      if (!(await discard())) return;
      setSaved(false);
      setDraft(next);
    });
  }
  function save() {
    if (!draft) return;
    setBusy(true);
    void run(async () => {
      try {
        const body = {
          name: draft.name,
          policy: draft.policy,
          is_default: draft.is_default,
          ...(draft.id ? { revision: draft.revision } : {}),
        };
        const result = await api.request<DecisionProfile>(
          draft.id ? `/api/v1/decision-profiles/${draft.id}` : "/api/v1/decision-profiles",
          draft.id ? "PUT" : "POST",
          body,
        );
        await load(result.id);
        setSaved(true);
        onChanged();
      } finally {
        setBusy(false);
      }
    });
  }
  function remove() {
    if (!draft?.id) return;
    const id = draft.id;
    void run(async () => {
      if (
        !(await confirm(
          `Delete ${draft.name}? Requests and libraries using it fall back to the default profile.`,
          "Delete profile",
        ))
      )
        return;
      await api.request(`/api/v1/decision-profiles/${id}`, "DELETE");
      setDraft(null);
      await load();
      onChanged();
    });
  }
  return (
    <section className="settings-section decision-settings" aria-label="Decision profiles">
      <div className="section-heading">
        <h2>Decision profiles</h2>
        <button
          type="button"
          className="button-with-icon"
          disabled={!draft}
          onClick={() =>
            draft &&
            choose({
              id: null,
              name: `${draft.name} copy`,
              policy: draft.policy,
              is_default: false,
              revision: null,
            })
          }
        >
          <Icon name="plus" />
          Duplicate
        </button>
      </div>
      <ul className="decision-profile-list">
        {profiles.map((profile) => (
          <li key={profile.id}>
            <button
              type="button"
              aria-current={profile.id === draft?.id || undefined}
              onClick={() => choose(draftOf(profile))}
            >
              <strong>{profile.name}</strong>
              {profileSummary(profile.policy) !== profile.name && (
                <span>{profileSummary(profile.policy)}</span>
              )}
              {profile.is_default && <span className="decision-default">Default</span>}
            </button>
          </li>
        ))}
      </ul>
      {draft && (
        <form
          className="decision-layout"
          aria-label={draft.name || "New profile"}
          onChange={() => setSaved(false)}
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <ProfileEditor
            key={draft.id ?? "new"}
            draft={draft}
            change={(next) => {
              setSaved(false);
              setDraft(next);
            }}
          />
          <DecisionTester api={api} policy={draft.policy} />
          <div className="decision-actions">
            <button className="primary" disabled={busy || !dirty || !draft.name.trim()}>
              {draft.id ? "Save profile" : "Create profile"}
            </button>
            {dirty && stored && (
              <button type="button" disabled={busy} onClick={() => setDraft(draftOf(stored))}>
                Discard changes
              </button>
            )}
            {saved && <span role="status">Saved</span>}
            {stored && !stored.is_default && (
              <button type="button" className="decision-delete" disabled={busy} onClick={remove}>
                Delete profile
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
