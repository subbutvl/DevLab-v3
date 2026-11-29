import type { ReactNode } from "react";

export interface SettingRowProps {
  label: string;
  description?: string;
  /** id of the control, for the label's htmlFor. */
  controlId?: string;
  children: ReactNode;
}

export function SettingRow({ label, description, controlId, children }: SettingRowProps) {
  return (
    <div className="flex items-center justify-between gap-6 border-b py-3 last:border-b-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={controlId} className="text-body font-medium">
          {label}
        </label>
        {description ? <p className="text-small text-muted-foreground">{description}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
