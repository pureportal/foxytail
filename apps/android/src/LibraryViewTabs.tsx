import { Tabs } from "./PageHeading";

export function LibraryViewTabs({
  franchises,
  focused,
  showLibrary,
  showFranchises,
}: {
  franchises: boolean;
  focused: boolean;
  showLibrary: () => void;
  showFranchises: () => void;
}) {
  return (
    <Tabs
      options={[
        ["library", "Library"],
        ["franchises", "Franchises"],
      ]}
      value={franchises ? "franchises" : "library"}
      preferredFocus={focused}
      change={(view) => (view === "franchises" ? showFranchises() : showLibrary())}
    />
  );
}
