import { useEffect, useState } from "react";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";
import { Icon } from "./Icon";
import { notify } from "./Toasts";
import { useContextMenu, type MenuAction } from "./ContextMenu";
import { TabIndicator } from "./TabIndicator";

export type LibraryManagement = {
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  manage: (page: string) => void;
};

export function useLibraries(api: Api, kinds?: readonly string[]) {
  const [libraries, setLibraries] = useState<Library[]>([]);
  useEffect(() => {
    let active = true;
    void catalog_libraries(api)
      .then((all) => {
        if (active)
          setLibraries(kinds ? all.filter((library) => holdsAnyKind(library, kinds)) : all);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, kinds?.join()]);
  return libraries;
}

function libraryActions(
  api: Api,
  libraries: Library[],
  { run, manage }: LibraryManagement,
): MenuAction[] {
  return [
    ...libraries.map((library): MenuAction => ({
      label: libraries.length === 1 ? "Scan library" : `Scan ${library.name}`,
      icon: "refresh",
      onSelect: () =>
        void run(async () => {
          await api.request(`/api/v1/libraries/${library.id}/scan`, "POST");
          notify(`${library.name} scan started`);
        }),
    })),
    "separator",
    { label: "Library settings", icon: "library", onSelect: () => manage("libraries") },
  ];
}

function CategoryTab({
  api,
  library,
  selected,
  management,
  onSelect,
}: {
  api: Api;
  library: Library;
  selected: boolean;
  management?: LibraryManagement;
  onSelect: () => void;
}) {
  const context = useContextMenu(`${library.name} actions`, () =>
    management ? libraryActions(api, [library], management) : [],
  );
  return (
    <>
      <button
        aria-current={selected ? "page" : undefined}
        onClick={onSelect}
        {...(management?.admin ? context.triggerProps : {})}
      >
        {library.protected && <Icon name="lock" />}
        {library.name}
      </button>
      {context.menu}
    </>
  );
}

export function CategoryTabs({
  api,
  kinds,
  value,
  label,
  management,
  onChange,
}: {
  api: Api;
  kinds: readonly string[];
  value: string;
  label: string;
  management?: LibraryManagement;
  onChange: (library: string) => void;
}) {
  const libraries = useLibraries(api, kinds);
  if (libraries.length < 2 && !value) return null;
  return (
    <nav className="view-tabs category-tabs" aria-label={label}>
      <TabIndicator />
      <button aria-current={value ? undefined : "page"} onClick={() => onChange("")}>
        All
      </button>
      {libraries.map((library) => (
        <CategoryTab
          key={library.id}
          api={api}
          library={library}
          selected={value === library.id}
          management={management}
          onSelect={() => onChange(library.id)}
        />
      ))}
    </nav>
  );
}

export function ManageLibrariesButton({
  api,
  kinds,
  library,
  management,
  actions = [],
}: {
  api: Api;
  kinds?: readonly string[];
  library?: string;
  management: LibraryManagement;
  actions?: MenuAction[];
}) {
  const libraries = useLibraries(api, kinds);
  const scoped = library ? libraries.filter((entry) => entry.id === library) : libraries;
  const context = useContextMenu("Manage libraries", () => [
    ...actions,
    ...libraryActions(api, scoped, management),
  ]);
  if (!management.admin) return null;
  return (
    <>
      <button
        type="button"
        className="button-with-icon"
        aria-haspopup="menu"
        onClick={(event) => context.openFrom(event.currentTarget)}
      >
        <Icon name="library" />
        Manage
      </button>
      {context.menu}
    </>
  );
}
