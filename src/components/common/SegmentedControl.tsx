import type { LucideIcon } from "lucide-react";

export interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
}

/** A few choices side by side. Native radio buttons, so the arrow keys work. */
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className="inline-flex h-7 items-center rounded-md border p-0.5"
    >
      {props.options.map(({ value, label, icon: Icon }) => (
        <label
          key={value}
          className="relative flex h-full cursor-pointer items-center gap-1.5 rounded-sm px-2 text-small text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground has-checked:bg-muted has-checked:font-medium has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
        >
          <input
            type="radio"
            name={props.label}
            className="absolute inset-0 cursor-pointer opacity-0"
            checked={props.value === value}
            onChange={() => {
              props.onChange(value);
            }}
          />
          {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
          {label}
        </label>
      ))}
    </div>
  );
}
