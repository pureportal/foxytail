import type { AmbientController } from "@foxytail/features";
import { MoreButton, useContextMenu } from "../../ContextMenu";
import { StripPicture } from "./StripPicture";

export function StripCard({
  controller,
  edit,
  guide,
  remove,
}: {
  controller: AmbientController;
  edit: () => void;
  guide: () => void;
  remove: () => void;
}) {
  const { triggerProps, openFrom, menu } = useContextMenu(controller.name, () => [
    { label: "Edit", icon: "edit", onSelect: edit },
    { label: "Set up with the lights", icon: "lightbulb", onSelect: guide },
    "separator",
    { label: "Remove", icon: "trash", danger: true, onSelect: remove },
  ]);
  return (
    <li className="strip-card">
      <button type="button" onClick={edit} {...triggerProps}>
        <StripPicture segments={controller.segments} />
        <strong>{controller.name}</strong>
        <span>{controller.ledCount} LEDs</span>
      </button>
      <MoreButton label={`More for ${controller.name}`} onOpen={openFrom} />
      {menu}
    </li>
  );
}
