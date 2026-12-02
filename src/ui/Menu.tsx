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

/** A button that opens a list of actions. It closes once one is chosen, on Escape, and on a
 *  click elsewhere. */
export function Menu({ label, items, align = "right", title, name, footer, testId }: Props) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      const m = menu.current;
      if (m?.open && !(e.target instanceof Node && m.contains(e.target))) m.open = false;
    };
    const escape = (e: KeyboardEvent) => {
      const m = menu.current;
      if (e.key === "Escape" && m?.open) {
        m.open = false;
        m.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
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
              role="menuitem"
              className={item.group ? "group" : undefined}
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                closed();
                item.onSelect?.();
              }}
            >
              {item.label}
            </button>
          ),
        )}
        {footer && <p className="menu-footer">{footer}</p>}
      </div>
    </details>
  );
}
