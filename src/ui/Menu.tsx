import { useEffect, useRef, type ReactNode } from "react";

export interface MenuItem {
  label: string;
  onSelect: () => void;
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
  testId?: string;
}

/** A button that opens a list of actions. It closes once one is chosen, on Escape, and on a
 *  click elsewhere. */
export function Menu({ label, items, align = "right", title, testId }: Props) {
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

  return (
    <details className={`menu ${align}`} ref={menu} data-testid={testId}>
      <summary title={title}>{label}</summary>
      <div className="menu-items" role="menu">
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.group ? "group" : undefined}
            disabled={item.disabled}
            title={item.title}
            onClick={() => {
              if (menu.current) menu.current.open = false;
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </details>
  );
}
