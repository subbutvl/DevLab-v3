import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

const MIN = 20;
const MAX = 80;
const STEP = 5;

export interface SplitViewProps {
  left: ReactNode;
  right: ReactNode;
}

const clamp = (percent: number) => Math.min(MAX, Math.max(MIN, percent));

/** Two panes with a divider that moves with the mouse or the arrow keys. */
export function SplitView({ left, right }: SplitViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(50);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = container.current?.getBoundingClientRect();
    if (!box || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setPercent(clamp(((event.clientX - box.left) / box.width) * 100));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") setPercent(clamp(percent - STEP));
    else if (event.key === "ArrowRight") setPercent(clamp(percent + STEP));
    else if (event.key === "Home") setPercent(MIN);
    else if (event.key === "End") setPercent(MAX);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={container} className="flex h-full min-h-0">
      <div className="min-w-0 overflow-hidden" style={{ width: `${String(percent)}%` }}>
        {left}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize the panes"
        aria-orientation="vertical"
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={Math.round(percent)}
        className="w-1.5 shrink-0 cursor-col-resize touch-none border-l bg-muted/40 outline-none hover:bg-muted focus-visible:bg-ring"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      />
      <div className="min-w-0 flex-1 overflow-auto">{right}</div>
    </div>
  );
}
