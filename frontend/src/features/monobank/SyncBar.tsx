import { cn } from "@/lib/utils.ts";

export function SyncBar(props: { percent: number | null; label: string; className?: string }) {
  const { percent } = props;

  return (
    <>
      <progress
        className="sr-only"
        aria-label={props.label}
        max={100}
        {...(percent === null ? {} : { value: percent })}
      />

      <div
        aria-hidden
        className={cn("overflow-hidden rounded-pill bg-sidebar-border", props.className ?? "h-3")}
      >
        <div
          className={cn(
            "h-full rounded-pill bg-linear-to-r from-accent-from to-accent-to transition-[width] duration-700",
            percent === null && "w-1/3 animate-sync-sweep motion-reduce:animate-none",
          )}
          {...(percent === null ? {} : { style: { width: `${Math.max(percent, 3)}%` } })}
        />
      </div>
    </>
  );
}
