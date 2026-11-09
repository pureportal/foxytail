import { useEffect, useState } from "react";
import { catalog_libraries, type Api } from "@foxytail/sdk";
import type { Library, TitleCategory } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";
import { Icon } from "./Icon";
import { notify } from "./Toasts";
import { useContextMenu, type MenuAction } from "./ContextMenu";
import { TabIndicator } from "./TabIndicator";
import { FilterSelect } from "./TitleFilters";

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

const categoryOrder: readonly TitleCategory[] = ["standard", "anime"];

export function CategoryTabs({
  label,
  categories,
  labels,
  value,
  onChange,
}: {
  label: string;
  categories: readonly TitleCategory[];
  labels: Record<TitleCategory, string>;
  value: TitleCategory | "";
  onChange: (category: TitleCategory | "") => void;
}) {
  const shown = categoryOrder.filter(
    (category) => category === value || categories.includes(category),
  );
  if (shown.length < 2 && !value) return null;
  return (
    <nav className="view-tabs category-tabs" aria-label={label}>
      <TabIndicator />
      <button aria-current={value ? undefined : "page"} onClick={() => onChange("")}>
        All
      </button>
      {shown.map((category) => (
        <button
          key={category}
          aria-current={value === category ? "page" : undefined}
          onClick={() => onChange(category)}
        >
          {labels[category]}
        </button>
      ))}
    </nav>
  );
}

export function LibraryFilter({
  api,
  kinds,
  value,
  onChange,
}: {
  api: Api;
  kinds: readonly string[];
  value: string;
  onChange: (library: string) => void;
}) {
  const libraries = useLibraries(api, kinds);
  if (libraries.length < 2 && !value) return null;
  return (
    <FilterSelect
      label="Library"
      value={value}
      options={[
        ["", "All libraries"],
        ...libraries.map((library) => [library.id, library.name] as const),
      ]}
      onChange={onChange}
    />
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
