import { titleStateChoices, type StatefulTitle } from "@foxytail/features";
import { Button } from "./controls";

export function TitleStateButtons({
  type,
  favorite,
  watched,
  started,
  disabled,
  onFavorite,
  onWatched,
}: {
  type: StatefulTitle["type"];
  favorite: boolean;
  watched: boolean;
  started: boolean;
  disabled: boolean;
  onFavorite: (favorite: boolean) => void;
  onWatched: (watched: boolean) => void;
}) {
  const choices = titleStateChoices(type, { favorite, watched, started });
  return [
    ...choices.filter((choice) => choice.kind === "watched"),
    ...choices.filter((choice) => choice.kind === "favorite"),
  ].map((choice) =>
    choice.kind === "favorite" ? (
      <Button
        key={choice.label}
        label={choice.label}
        icon={favorite ? "favoriteFilled" : "favorite"}
        selected={favorite}
        disabled={disabled}
        action={() => onFavorite(choice.value)}
      />
    ) : (
      <Button
        key={choice.label}
        title={choice.label}
        icon={choice.value ? "check" : "refresh"}
        disabled={disabled}
        action={() => onWatched(choice.value)}
      />
    ),
  );
}
