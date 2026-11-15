import { parseTheme, serializeTheme, type Theme } from "@foxytail/design";
import { profile_appearance, profile_appearance_update, type Api } from "@foxytail/sdk";

export async function loadAppearance(api: Api): Promise<Theme | null> {
  const { theme } = await profile_appearance(api);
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
    return profile_appearance_update(api, {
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
