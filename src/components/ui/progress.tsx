"use client";

import React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";
import { cn } from "@/lib/utils";

export interface KatanProgressProps
  extends React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> {
  value?: number;
  indicatorColor?: string;
}

export const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  KatanProgressProps
>(({ className, value = 0, indicatorColor, ...props }, ref) => {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <ProgressPrimitive.Root
      ref={ref}
      value={clamped}
      className={cn(
        "relative h-2.5 w-full overflow-hidden rounded-full border border-[#D4BC96] bg-[#E8D5B3]",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className="h-full w-full flex-1 rounded-full transition-transform duration-300 ease-out"
        style={{
          transform: `translateX(-${100 - clamped}%)`,
          backgroundColor: indicatorColor ?? "#C97A16",
        }}
      />
    </ProgressPrimitive.Root>
  );
});

Progress.displayName = "Progress";
