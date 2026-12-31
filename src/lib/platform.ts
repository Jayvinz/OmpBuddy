const platformName = typeof navigator === "undefined" ? "" : navigator.platform || "";

export const IS_MAC = /mac/i.test(platformName);
export const PLATFORM = IS_MAC ? "darwin" : /win/i.test(platformName) ? "win32" : "linux";
export const MODIFIER_SYMBOL = IS_MAC ? "⌘" : "Ctrl+";
