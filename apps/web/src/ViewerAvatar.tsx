import { viewerInitial } from "@foxytail/features";
import "./viewer-avatar.css";

export function ViewerAvatar({ name, avatar }: { name: string; avatar?: string | null }) {
  return (
    <span className="viewer-avatar" aria-hidden="true">
      {avatar ? <img src={avatar} alt="" /> : viewerInitial(name)}
    </span>
  );
}
