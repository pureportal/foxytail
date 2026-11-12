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
  return titleStateChoices(type, { favorite, watched, started }).map((choice) => (
    <Button
      key={choice.label}
      title={choice.label}
      icon={choice.kind === "favorite" ? "heart" : choice.value ? "check" : "refresh"}
      selected={choice.kind === "favorite" && favorite}
      disabled={disabled}
      action={() => (choice.kind === "favorite" ? onFavorite : onWatched)(choice.value)}
    />
  ));
}
