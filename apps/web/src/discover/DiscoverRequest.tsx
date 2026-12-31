import type { ReactNode } from "react";
import {
  requestAudioOptions,
  type DiscoverRequestOptions,
  type DiscoverTitle,
  type DiscoverTitleState,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { LanguageChoices } from "../LanguageChoices";
import { RequestVersions } from "../RequestVersions";
import { Spinner } from "../Spinner";
import { SeasonChoices } from "./SeasonChoices";

function RequestTuning({ model, state, options }: RequestProps) {
  const disabled = state.busy || options.requested;
  return (
    <div className="discover-request-tuning">
      <label>
        Audio
        <select
          value={state.audio ?? ""}
          disabled={disabled}
          onChange={(event) => model.chooseAudio(event.target.value)}
        >
          {requestAudioOptions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {options.seasons.length > 0 && (
        <label className={state.seasons.length === 1 ? undefined : "invisible"}>
          Episode
          <input
            inputMode="numeric"
            maxLength={5}
            placeholder="All"
            value={state.episode}
            disabled={disabled}
            onChange={(event) => model.chooseEpisode(event.target.value)}
          />
        </label>
      )}
    </div>
  );
}

type RequestProps = {
  model: DiscoverTitle;
  state: DiscoverTitleState;
  options: DiscoverRequestOptions;
};

export function DiscoverRequest({
  model,
  state,
  options,
  onRequest,
  onRequestVersion,
  openRequests,
  openSettings,
  openLibrary,
  children,
}: RequestProps & {
  onRequest: () => void;
  onRequestVersion: (resolution: number) => void;
  openRequests: () => void;
  openSettings: () => void;
  openLibrary: (() => void) | null;
  children: ReactNode;
}) {
  const choosing = options.requestable && !options.requested;
  const chosen = options.requestable && (choosing || state.requested);
  const versions = options.versionable && (
    <RequestVersions
      versions={state.item?.versions ?? []}
      skip={state.mainResolution ? [state.mainResolution] : []}
      disabled={state.busy}
      request={onRequestVersion}
    />
  );
  const extras = ((chosen && options.tunable) || versions) && (
    <div className="stable-slot discover-request-options">
      {chosen && options.tunable && (
        <div data-shown={!options.versioned || undefined}>
          <RequestTuning model={model} state={state} options={options} />
        </div>
      )}
      {versions && <div data-shown={options.versioned || undefined}>{versions}</div>}
    </div>
  );
  return (
    <form
      className="discover-request"
      aria-label="Request"
      onSubmit={(event) => {
        event.preventDefault();
        onRequest();
      }}
    >
      {chosen && options.seasons.length > 0 && (
        <SeasonChoices
          seasons={options.seasons}
          chosen={state.seasons}
          disabled={state.busy || options.requested}
          onAll={() => model.chooseSeasons([])}
          onToggle={(season) => model.toggleSeason(season)}
        />
      )}
      {chosen && options.languages.length > 0 && (
        <LanguageChoices
          choices={options.languages}
          chosen={options.chosenLanguages}
          disabled={state.busy || options.requested}
          onChange={(languages) => model.chooseLanguages(languages)}
        />
      )}
      {chosen && extras}
      <div className="media-playback">
        {openLibrary && (
          <button type="button" className="primary button-with-icon" onClick={openLibrary}>
            <Icon name="library" />
            Open in library
          </button>
        )}
        {options.requestable && (
          <span className="stable-slot discover-request-action">
            {chosen && (
              <button
                className={openLibrary ? "button-with-icon" : "primary button-with-icon"}
                data-shown={choosing || undefined}
                disabled={!options.ready || options.requested}
              >
                {state.busy || !state.acquisition ? <Spinner /> : <Icon name="plus" />}
                {options.label}
              </button>
            )}
            <button
              type="button"
              className="button-with-icon"
              data-shown={options.requested || undefined}
              onClick={openRequests}
            >
              <Icon name="requests" />
              View request
            </button>
          </span>
        )}
        {children}
      </div>
      {!chosen && extras}
      {chosen && options.missing && (
        <p className="discover-request-missing">
          {options.missing}{" "}
          <button type="button" className="link-button" onClick={openSettings}>
            Open Settings
          </button>
        </p>
      )}
    </form>
  );
}
