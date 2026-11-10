import { useEffect } from "react";
import { watchGamepads } from "./gamepad";
import { fromRemote, goBack, isBackKey, sendControllerKey } from "./remoteInput";
import {
  entryFocus,
  focusElement,
  nextFocus,
  rememberFocus,
  type Direction,
} from "./spatialNavigation";

const directions: Partial<Record<string, Direction>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};
const keys: Record<Direction, string> = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
};
const textTypes = new Set(["text", "search", "email", "url", "tel", "password", "number"]);
const dateTypes = new Set(["date", "time", "datetime-local", "month", "week"]);

type Reaction = "move" | "native" | "done";

function caretAtEdge(field: HTMLInputElement | HTMLTextAreaElement, direction: Direction) {
  const { selectionStart, selectionEnd, value } = field;
  if (selectionStart === null || selectionEnd === null) return true;
  return direction === "left" || direction === "up"
    ? selectionStart === 0 && selectionEnd === 0
    : selectionStart === value.length && selectionEnd === value.length;
}

function stepRange(range: HTMLInputElement, direction: Direction) {
  if (direction === "right") range.stepUp();
  else range.stepDown();
  range.dispatchEvent(new Event("input", { bubbles: true }));
  range.dispatchEvent(new Event("change", { bubbles: true }));
}

function reaction(event: KeyboardEvent, direction: Direction): Reaction {
  const target = event.target;
  const horizontal = direction === "left" || direction === "right";
  const remote = fromRemote(event);
  if (target instanceof HTMLTextAreaElement)
    return !event.isTrusted || caretAtEdge(target, direction) ? "move" : "native";
  if (target instanceof HTMLElement && target.isContentEditable) return "native";
  if (target instanceof HTMLSelectElement) return remote || horizontal ? "move" : "native";
  if (!(target instanceof HTMLInputElement)) return "move";
  if (target.type === "range") {
    if (!horizontal) return "move";
    if (event.isTrusted) return "native";
    stepRange(target, direction);
    return "done";
  }
  if (target.type === "radio" || dateTypes.has(target.type)) return remote ? "move" : "native";
  if (!textTypes.has(target.type) || !event.isTrusted) return "move";
  if (horizontal) return caretAtEdge(target, direction) ? "move" : "native";
  return remote || (target.type !== "number" && !target.list) ? "move" : "native";
}

function cycleOption(select: HTMLSelectElement) {
  select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function activate(element: Element | null) {
  if (!(element instanceof HTMLElement) || element === document.body) {
    const entry = entryFocus();
    if (entry) focusElement(entry);
    return;
  }
  if (element instanceof HTMLSelectElement) {
    try {
      element.showPicker();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotAllowedError")) throw error;
      cycleOption(element);
    }
    return;
  }
  if (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && textTypes.has(element.type))
  )
    return;
  element.click();
}

export function useRemoteControl() {
  useEffect(() => {
    const focused = (event: FocusEvent) => {
      if (event.target instanceof Element) rememberFocus(event.target);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isBackKey(event)) {
        if (goBack()) event.preventDefault();
        return;
      }
      const direction = directions[event.key];
      if (!direction || event.shiftKey) return;
      const response = reaction(event, direction);
      if (response === "native") return;
      if (response === "done") {
        event.preventDefault();
        return;
      }
      const next = nextFocus(document.activeElement, direction);
      if (!next) {
        if (event.target instanceof HTMLSelectElement) event.preventDefault();
        return;
      }
      event.preventDefault();
      focusElement(next);
    };
    document.addEventListener("focusin", focused);
    window.addEventListener("keydown", keydown);
    const stop = watchGamepads({
      direction: (direction, repeat) => {
        sendControllerKey("keydown", keys[direction], { repeat });
        sendControllerKey("keyup", keys[direction]);
      },
      press: (button) => {
        if (button === "confirm") {
          if (!sendControllerKey("keydown", "Enter")) activate(document.activeElement);
        } else if (button === "back") goBack();
        else if (button === "menu") sendControllerKey("keydown", "ContextMenu");
        else if (button === "search") sendControllerKey("keydown", "k", { ctrlKey: true });
        else {
          const entry = entryFocus();
          if (entry) focusElement(entry);
        }
      },
      release: (button) => {
        if (button === "confirm") sendControllerKey("keyup", "Enter");
      },
    });
    return () => {
      stop();
      document.removeEventListener("focusin", focused);
      window.removeEventListener("keydown", keydown);
    };
  }, []);
}
