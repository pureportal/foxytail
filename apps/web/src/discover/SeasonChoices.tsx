import type { DiscoverSeason } from "@foxytail/contracts";
import { seasonChoices, type SeasonChoice } from "@foxytail/features";
import { Icon } from "../Icon";
import "./season-choices.css";

function SeasonTile({
  choice: { name, year, episodes, chosen },
  onChange,
}: {
  choice: SeasonChoice;
  onChange: () => void;
}) {
  return (
    <label className="season-choice">
      <input type="checkbox" checked={chosen} onChange={onChange} />
      <span className="season-choice-card">
        <span className="season-choice-name">{name}</span>
        <span className="season-choice-detail">{year}</span>
        <span className="season-choice-detail">{episodes}</span>
        <Icon name="check" />
      </span>
    </label>
  );
}

export function SeasonChoices({
  seasons,
  chosen,
  disabled,
  onAll,
  onToggle,
}: {
  seasons: readonly DiscoverSeason[];
  chosen: readonly number[];
  disabled: boolean;
  onAll: () => void;
  onToggle: (season: number) => void;
}) {
  return (
    <fieldset className="season-choices" aria-label="Seasons" disabled={disabled}>
      {seasonChoices(seasons, chosen).map((choice) => (
        <SeasonTile
          key={choice.season ?? "all"}
          choice={choice}
          onChange={() => (choice.season === null ? onAll() : onToggle(choice.season))}
        />
      ))}
    </fieldset>
  );
}
