import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Modal } from "./Modal";

export function ActionDialog({
  label,
  title = label,
  icon,
  primary = false,
  disabled = false,
  children,
}: {
  label: string;
  title?: string;
  icon?: IconName;
  primary?: boolean;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`${primary ? "primary " : ""}button-with-icon`}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {icon && <Icon name={icon} />}
        {label}
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          {children(() => setOpen(false))}
        </Modal>
      )}
    </>
  );
}
