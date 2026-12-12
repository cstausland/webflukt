import { useEffect, useRef, type ReactNode } from "react";

export interface MenuItem {
  label: string;
  /** What the item does; or `href`, a page it opens in a new tab. */
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
  /** A line above the item, to group the items. */
  group?: boolean;
  title?: string;
  /** For an item ticked on and off: whether it is ticked. The menu stays open as it changes. */
  checked?: boolean;
}

interface Props {
  label: ReactNode;
  items: MenuItem[];
  /** Which side the items line up with. */
  align?: "left" | "right";
  title?: string;
  /** The button's name for screen readers, where its label is a sign. */
  name?: string;
  /** A line of text under the items. */
  footer?: ReactNode;
  testId?: string;
}

/** A button that opens a list of actions. Tab or the arrow keys move through them. It closes
 *  once one is chosen, except for items ticked on and off, on Escape, and on a click elsewhere. */
export function Menu({ label, items, align = "right", title, name, footer, testId }: Props) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      const m = menu.current;
      if (m?.open && !(e.target instanceof Node && m.contains(e.target))) m.open = false;
    };
    const keys = (e: KeyboardEvent) => {
      const m = menu.current;
      if (!m?.open) return;
      if (e.key === "Escape") {
        m.open = false;
        m.querySelector("summary")?.focus();
        return;
      }
      // The arrow keys, Home and End move through the items, as in a menu; Tab does too.
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      if (!(document.activeElement instanceof Node && m.contains(document.activeElement))) return;
      const items = [...m.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
      if (items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === "Home" ? 0
        : e.key === "End" ? items.length - 1
        : e.key === "ArrowDown" ? (at + 1) % items.length
        : at <= 0 ? items.length - 1
        : at - 1;
      items[next]!.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", keys);
    };
  }, []);

  const closed = () => {
    if (menu.current) menu.current.open = false;
  };

  return (
    <details className={`menu ${align}`} ref={menu} data-testid={testId}>
      <summary title={title} aria-label={name}>
        {label}
      </summary>
      <div className="menu-items" role="menu">
        {items.map((item) =>
          item.href ? (
            <a
              key={item.label}
              role="menuitem"
              className={item.group ? "group" : undefined}
              href={item.href}
              target="_blank"
              rel="noopener"
              title={item.title}
              onClick={closed}
            >
              {item.label}
            </a>
          ) : (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked}
              className={item.group ? "group" : undefined}
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                if (item.checked === undefined) closed();
                item.onSelect?.();
              }}
            >
              {item.checked !== undefined && (
                <span className="tick" aria-hidden="true">
                  {item.checked ? "✓" : ""}
                </span>
              )}
              {item.label}
            </button>
          ),
        )}
        {footer && <p className="menu-footer">{footer}</p>}
      </div>
    </details>
  );
}
