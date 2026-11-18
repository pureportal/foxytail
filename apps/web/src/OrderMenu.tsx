import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { SortOrder } from "@foxytail/contracts";
import { Icon, type IconName } from "./Icon";
import "./order-menu.css";
import { fromRemote } from "./remoteInput";

export type OrderDirection = {
  value: SortOrder;
  labels: Record<SortOrder, string>;
  onChange: (order: SortOrder) => void;
};

function sortIcon(key: string): IconName {
  if (key.startsWith("rating_")) return "favorite";
  if (key.startsWith("runtime")) return "clock";
  if (key.startsWith("year") || key === "added") return "calendar";
  if (key.startsWith("watched")) return "history";
  return "sort";
}

export function OrderMenu({
  value,
  options,
  onChange,
  direction,
}: {
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
  direction?: OrderDirection;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const choices = Object.entries(options);
  const typing = useRef({ text: "", time: 0 });
  const close = (restore: boolean) => {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const element = menu.current;
    const anchor = trigger.current.getBoundingClientRect();
    const width = element.getBoundingClientRect().width;
    const below = Math.max(0, window.innerHeight - anchor.bottom - 16);
    const above = Math.max(0, anchor.top - 16);
    const naturalHeight = element.scrollHeight + element.offsetHeight - element.clientHeight;
    const opensBelow = naturalHeight <= below || below >= above;
    const maxHeight = opensBelow ? below : above;
    const height = Math.min(naturalHeight, maxHeight);
    Object.assign(element.style, {
      left: `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`,
      top: `${opensBelow ? anchor.bottom + 8 : Math.max(8, anchor.top - height - 8)}px`,
      maxHeight: `${maxHeight}px`,
    });
    typing.current = { text: "", time: 0 };
    element.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (
        !menu.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const dismiss = () => {
      if (menu.current?.contains(document.activeElement))
        trigger.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    const scroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) dismiss();
    };
    const resize = () => dismiss();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []),
    ];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let target: HTMLButtonElement | undefined;
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      close(true);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      return;
    }
    if (event.key === "ArrowDown") target = buttons[(index + 1) % buttons.length];
    if (event.key === "ArrowUp") target = buttons[(index - 1 + buttons.length) % buttons.length];
    if (event.key === "Home") target = buttons[0];
    if (event.key === "End") target = buttons.at(-1);
    if (
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const now = Date.now();
      typing.current = {
        text:
          (now - typing.current.time < 700 ? typing.current.text : "") + event.key.toLowerCase(),
        time: now,
      };
      const search = [...typing.current.text].every((letter) => letter === event.key.toLowerCase())
        ? event.key.toLowerCase()
        : typing.current.text;
      typing.current.text = search;
      const start = search.length === 1 ? index + 1 : Math.max(0, index);
      target = [...buttons.slice(start), ...buttons.slice(0, start)].find((button) =>
        button.textContent?.trim().toLowerCase().startsWith(search),
      );
    } else {
      typing.current = { text: "", time: 0 };
    }
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }

  return (
    <div className="title-sort">
      <button
        ref={trigger}
        type="button"
        className="order-menu-trigger"
        aria-label={`Order by: ${options[value]}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !fromRemote(event)) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon name="sort" />
        <span>{options[value]}</span>
        <Icon name="chevronDown" />
      </button>
      {direction && (
        <button
          type="button"
          className="order-direction"
          aria-label={direction.labels[direction.value]}
          title={direction.labels[direction.value]}
          onClick={() => direction.onChange(direction.value === "asc" ? "desc" : "asc")}
        >
          <Icon name={direction.value === "asc" ? "arrowUp" : "arrowDown"} />
        </button>
      )}
      {open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            className="order-menu"
            role="menu"
            aria-label="Order by"
            onKeyDown={navigate}
          >
            <div className="order-menu-heading" aria-hidden="true">
              Order by
            </div>
            {choices.map(([key, label], index) => {
              const icon = sortIcon(key);
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={key === value}
                  tabIndex={-1}
                  data-divider={
                    (key.startsWith("rating_") && !choices[index - 1]?.[0].startsWith("rating_")) ||
                    undefined
                  }
                  onClick={() => {
                    close(true);
                    onChange(key);
                  }}
                >
                  <Icon name={icon} />
                  <span>{label}</span>
                  {key === value && <Icon name="check" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
