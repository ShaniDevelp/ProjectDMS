"use client";

import { forwardRef, type AnchorHTMLAttributes } from "react";

/** True while the open popup was opened by `openDialog` (so closing can just step back in history). */
let pushedByUs = false;

/**
 * Opens a URL-driven popup (?edit=5, ?new=1) instantly: the URL changes through the History API, which Next.js
 * picks up on the client (useSearchParams) without asking the server to re-render the page.
 */
export function openDialog(href: string) {
  window.history.pushState(null, "", href);
  pushedByUs = true;
}

/** Closes it again: back one step if we opened it (keeps Back/Forward tidy), else swap the URL in place. */
export function closeDialog(href: string) {
  if (pushedByUs) {
    pushedByUs = false;
    window.history.back();
  } else {
    window.history.replaceState(null, "", href);
  }
}

/** The popup was left by saving (the router navigates away), not by closing. */
export function forgetDialog() {
  pushedByUs = false;
}

/** A normal link (works in a new tab / without JS) that opens the popup instantly on a plain click. */
export const DialogLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }>(function DialogLink(
  { href, onClick, ...rest },
  ref,
) {
  return (
    <a
      ref={ref}
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openDialog(href);
      }}
      {...rest}
    />
  );
});
