import type { Direction } from "./spatialNavigation";

export type ControllerButton = "confirm" | "back" | "menu" | "search" | "navigation";

export type ControllerHandlers = {
  direction: (direction: Direction, repeat: boolean) => void;
  press: (button: ControllerButton) => void;
  release: (button: ControllerButton) => void;
};

const buttons: Record<number, ControllerButton> = {
  0: "confirm",
  1: "back",
  2: "menu",
  3: "search",
  9: "navigation",
};
const pad: Record<number, Direction> = { 12: "up", 13: "down", 14: "left", 15: "right" };
const stickThreshold = 0.6;
const firstRepeat = 400;
const nextRepeat = 110;

function pressedControls(gamepad: Gamepad) {
  const pressed = new Set<string>();
  gamepad.buttons.forEach((button, index) => {
    if (button.pressed && (index in buttons || index in pad)) pressed.add(String(index));
  });
  const [x = 0, y = 0] = gamepad.axes;
  if (y <= -stickThreshold) pressed.add("12");
  if (y >= stickThreshold) pressed.add("13");
  if (x <= -stickThreshold) pressed.add("14");
  if (x >= stickThreshold) pressed.add("15");
  return pressed;
}

export function watchGamepads(handlers: ControllerHandlers) {
  let frame = 0;
  const held = new Map<string, number>();
  const poll = (time: number) => {
    const gamepads = navigator.getGamepads().filter((gamepad) => gamepad !== null);
    if (!gamepads.length) {
      held.clear();
      frame = 0;
      return;
    }
    const pressed = new Set<string>();
    for (const gamepad of gamepads)
      for (const control of pressedControls(gamepad)) pressed.add(control);
    for (const control of pressed) {
      const index = Number(control);
      const direction = pad[index];
      const repeatAt = held.get(control);
      if (repeatAt === undefined) {
        held.set(control, time + firstRepeat);
        if (direction) handlers.direction(direction, false);
        else handlers.press(buttons[index]!);
      } else if (direction && time >= repeatAt) {
        held.set(control, time + nextRepeat);
        handlers.direction(direction, true);
      }
    }
    for (const control of held.keys()) {
      if (pressed.has(control)) continue;
      held.delete(control);
      const button = buttons[Number(control)];
      if (button) handlers.release(button);
    }
    frame = requestAnimationFrame(poll);
  };
  const watch = () => {
    if (!frame) frame = requestAnimationFrame(poll);
  };
  window.addEventListener("gamepadconnected", watch);
  if (navigator.getGamepads?.().some((gamepad) => gamepad !== null)) watch();
  return () => {
    window.removeEventListener("gamepadconnected", watch);
    cancelAnimationFrame(frame);
    frame = 0;
  };
}
