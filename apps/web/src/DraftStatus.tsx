import { FormStatus } from "./FormStatus";

export function DraftStatus({
  dirty,
  saved,
  busy,
  onDiscard,
}: {
  dirty: boolean;
  saved: boolean;
  busy: boolean;
  onDiscard: () => void;
}) {
  return (
    <span className="stable-slot">
      <button
        type="button"
        data-shown={dirty || undefined}
        disabled={busy || !dirty}
        onClick={onDiscard}
      >
        Discard changes
      </button>
      <FormStatus shown={saved && !dirty}>Saved</FormStatus>
    </span>
  );
}
