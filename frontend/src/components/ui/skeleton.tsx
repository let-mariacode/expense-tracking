import { cn } from "@/lib/utils.ts";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      className={cn("animate-skeleton bg-skeleton motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

export function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 p-3">
      <Skeleton className="size-10 shrink-0 rounded-13" />

      <div className="grid flex-1 gap-2">
        <Skeleton className="h-3 w-11/20 rounded-pill" />
        <Skeleton className="h-2.5 w-7/20 rounded-pill" />
      </div>

      <Skeleton className="h-3 w-15 rounded-pill" />
    </div>
  );
}

export function SkeletonHero({ className }: { className?: string }) {
  return <Skeleton className={cn("h-17.5 rounded-16", className)} />;
}
