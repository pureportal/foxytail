import { parseTheme, serializeTheme, type Theme } from "@foxytail/design";
import { get_appearance, update_appearance, type Api } from "@foxytail/sdk";

export async function loadAppearance(api: Api): Promise<Theme | null> {
  const { theme } = await get_appearance(api);
  return theme ? parseTheme(JSON.stringify(theme)) : null;
}

export function appearanceSaver(api: Api, onError: (error: unknown) => void, delay = 600) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Theme | null = null;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const theme = pending;
    pending = null;
    if (!theme) return Promise.resolve();
    return update_appearance(api, {
      theme: JSON.parse(serializeTheme(theme)) as Record<string, never>,
    }).catch(onError);
  };
  return {
    save(theme: Theme) {
      pending = theme;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), delay);
    },
    flush,
  };
}
