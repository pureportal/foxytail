import { Icon } from "./Icon";
import { StableLabel } from "./StableLabel";

export function DiscoverFollow({
  followed,
  onChange,
}: {
  followed: boolean;
  onChange: (followed: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="button-with-icon"
      aria-pressed={followed}
      onClick={() => onChange(!followed)}
    >
      <Icon name={followed ? "bellRing" : "bell"} />
      <StableLabel value={followed ? "Following" : "Follow"} options={["Follow", "Following"]} />
    </button>
  );
}
