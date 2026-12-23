export type PopoverPlacement = "top" | "bottom";

export function choosePopoverPlacement(
  popoverRect: Pick<DOMRect, "height" | "bottom">,
  sourceRect: Pick<DOMRect, "top">,
  viewportHeight: number,
  gap: number,
): PopoverPlacement {
  if (popoverRect.bottom <= viewportHeight) return "bottom";

  if (sourceRect.top - gap - popoverRect.height >= 0) return "top";

  return "bottom";
}

export function showAnchoredPopover(popover: HTMLElement | null, source: HTMLElement): void {
  if (!popover) return;

  popover.dataset.placement = "bottom";

  // @ts-expect-error DOM types omit the source anchor option
  popover.showPopover({ source });

  const popoverRect = popover.getBoundingClientRect();
  const gap = Number.parseFloat(getComputedStyle(popover).marginTop) || 0;

  popover.dataset.placement = choosePopoverPlacement(
    popoverRect,
    source.getBoundingClientRect(),
    window.innerHeight,
    gap,
  );
}
