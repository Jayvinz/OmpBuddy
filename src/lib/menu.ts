export interface MenuAnchor {
  left: number;
  top: number;
  bottom: number;
  above?: boolean;
}

export interface MenuRect {
  left: number;
  right: number;
  top: number;
  width: number;
  height: number;
}

export interface MenuPosition {
  left: number;
  top: number;
}

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;
const SUBMENU_TOP_OFFSET = 8;

/** Below the anchor, flipped above on bottom overflow, clamped inside the viewport. */
export function placeMenu(
  anchor: MenuAnchor,
  size: Pick<MenuRect, "width" | "height">,
  viewport: { width: number; height: number },
): MenuPosition {
  let left = anchor.left;
  if (left + size.width > viewport.width - VIEWPORT_MARGIN) left = viewport.width - size.width - VIEWPORT_MARGIN;
  if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
  let top = anchor.above ? anchor.top - VIEWPORT_MARGIN - size.height : anchor.bottom + ANCHOR_GAP;
  if (!anchor.above && top + size.height > viewport.height - VIEWPORT_MARGIN) {
    top = anchor.top - size.height - ANCHOR_GAP;
  }
  if (top + size.height > viewport.height - VIEWPORT_MARGIN) top = viewport.height - size.height - VIEWPORT_MARGIN;
  if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN;
  return { left, top };
}

/** Right of the parent menu, flipped left on right overflow, vertically aligned with the trigger item. */
export function placeSubmenu(
  parent: Pick<MenuRect, "left" | "right">,
  item: Pick<MenuRect, "top">,
  size: Pick<MenuRect, "width" | "height">,
  viewport: { width: number; height: number },
): MenuPosition {
  let left = parent.right + ANCHOR_GAP;
  if (left + size.width > viewport.width - VIEWPORT_MARGIN) left = parent.left - size.width - ANCHOR_GAP;
  if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
  let top = item.top - SUBMENU_TOP_OFFSET;
  if (top + size.height > viewport.height - VIEWPORT_MARGIN) top = viewport.height - size.height - VIEWPORT_MARGIN;
  if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN;
  return { left, top };
}
