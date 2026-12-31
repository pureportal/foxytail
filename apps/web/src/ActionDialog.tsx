import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Modal } from "./Modal";

export function ActionDialog({
  label,
  title = label,
  icon,
  primary = false,
  disabled = false,
  iconOnly = false,
  steady = false,
  className,
  children,
}: {
  label: string;
  title?: string;
  icon?: IconName;
  primary?: boolean;
  disabled?: boolean;
  iconOnly?: boolean;
  steady?: boolean | "compact";
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={iconOnly ? "icon-button" : `${primary ? "primary " : ""}button-with-icon`}
        aria-haspopup="dialog"
        aria-label={iconOnly ? label : undefined}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {icon && <Icon name={icon} />}
        {!iconOnly && label}
      </button>
      {open && (
        <Modal title={title} steady={steady} className={className} onClose={() => setOpen(false)}>
          {children(() => setOpen(false))}
        </Modal>
      )}
    </>
  );
}
