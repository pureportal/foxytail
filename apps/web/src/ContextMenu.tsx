import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import "./context-menu.css";

export type MenuAction =
  | {
      label: string;
      icon?: IconName;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }
  | "separator";

type Anchor = { x: number; y: number; trigger: HTMLElement | null };

function ContextMenuPopup({
  label,
  actions,
  anchor,
  onClose,
}: {
  label: string;
  actions: MenuAction[];
  anchor: Anchor;
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: anchor.x, top: anchor.y });
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(anchor.x, innerWidth - width - 8)),
      top: Math.max(8, Math.min(anchor.y, innerHeight - height - 8)),
    });
    element.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [anchor]);
  useEffect(() => {
    const dismiss = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    const close = () => onClose();
    document.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [onClose]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const target =
      event.key === "ArrowDown"
        ? items[(index + 1) % items.length]
        : event.key === "ArrowUp"
          ? items[(index - 1 + items.length) % items.length]
          : event.key === "Home"
            ? items[0]
            : event.key === "End"
              ? items.at(-1)
              : null;
    if (target) {
      event.preventDefault();
      target.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose();
    }
  };
  return createPortal(
    <div
      ref={menu}
      className="context-menu"
      role="menu"
      aria-label={label}
      style={position}
      onKeyDown={move}
      onContextMenu={(event) => event.preventDefault()}
    >
      {actions.map((action, index) =>
        action === "separator" ? (
          <hr key={`separator-${index}`} />
        ) : (
          <button
            key={action.label}
            role="menuitem"
            disabled={action.disabled}
            data-danger={action.danger || undefined}
            onClick={() => {
              onClose();
              action.onSelect();
            }}
          >
            {action.icon ? <Icon name={action.icon} /> : <span aria-hidden="true" />}
            {action.label}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

export function useContextMenu(label: string, actions: () => MenuAction[]) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const timer = useRef<number | null>(null);
  const pressed = useRef(false);
  const close = useCallback(() => {
    setAnchor((current) => {
      current?.trigger?.focus({ preventScroll: true });
      return null;
    });
  }, []);
  const cancelPress = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancelPress, []);
  const openAt = (x: number, y: number, trigger: HTMLElement | null) =>
    setAnchor({ x, y, trigger });
  const openFrom = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    openAt(rect.left, rect.bottom + 4, element);
  };
  const triggerProps = {
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      cancelPress();
      openAt(event.clientX, event.clientY, event.currentTarget);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        openFrom(event.currentTarget);
      }
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType !== "touch") return;
      pressed.current = false;
      const { clientX, clientY } = event;
      const target = event.currentTarget;
      cancelPress();
      timer.current = window.setTimeout(() => {
        pressed.current = true;
        openAt(clientX, clientY, target);
      }, 550);
    },
    onPointerUp: cancelPress,
    onPointerCancel: cancelPress,
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (
        event.pointerType === "touch" &&
        (Math.abs(event.movementX) > 4 || Math.abs(event.movementY) > 4)
      )
        cancelPress();
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (!pressed.current) return;
      pressed.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
  const menu = anchor ? (
    <ContextMenuPopup label={label} actions={actions()} anchor={anchor} onClose={close} />
  ) : null;
  return { triggerProps, openFrom, menu };
}

export function MoreButton({
  label,
  onOpen,
}: {
  label: string;
  onOpen: (element: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      className="more-button"
      aria-label={label}
      aria-haspopup="menu"
      onClick={(event) => {
        event.stopPropagation();
        onOpen(event.currentTarget);
      }}
    >
      <Icon name="ellipsis" />
    </button>
  );
}
