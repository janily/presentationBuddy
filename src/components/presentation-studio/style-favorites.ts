import { useSyncExternalStore } from "react";

const key = "presentationBuddy.favoriteStyles.v1";
const changed = "presentationBuddy:favorites";
let temporary: string | undefined;

function subscribe(refresh: () => void) {
  window.addEventListener(changed, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("storage", refresh);
  };
}

function read() {
  try {
    return temporary ?? window.localStorage.getItem(key) ?? "";
  } catch {
    return temporary ?? "";
  }
}

// Style IDs are hyphenated slugs. Keep only IDs, never user prompts or decks.
export function useStyleFavorites() {
  const saved = useSyncExternalStore(subscribe, read, () => "");
  const favorites = new Set(saved.split(",").filter(Boolean));

  function toggle(id: string) {
    const next = new Set(read().split(",").filter(Boolean));
    if (!next.delete(id)) next.add(id);
    const value = Array.from(next).join(",");
    try {
      window.localStorage.setItem(key, value);
      temporary = undefined;
    } catch {
      // Private browsing may block storage. Keep favorites for this tab.
      temporary = value;
    }
    window.dispatchEvent(new Event(changed));
  }

  return { favorites, toggle };
}
