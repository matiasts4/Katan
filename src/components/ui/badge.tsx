import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide transition-colors",
  {
    variants: {
      variant: {
        default: "border-[#D8C3A0] bg-[#EFE0C4] text-[#3B2516]",
        secondary: "border-[#CBB088] bg-[#E8D5B3] text-[#4C3220]",
        outline: "border-[#C9AF86] bg-transparent text-[#261810]",
        destructive: "border-[#E3A09E] bg-[#FBE6E5] text-[#A8201E]",
        gold: "border-[#E4AE52] bg-[#FBECC8] text-[#854D0E]",
        forest: "border-[#94C9A9] bg-[#E2F3E8] text-[#1C5C36]",
        ocean: "border-[#8EC7DF] bg-[#DFEFF7] text-[#175775]",
        clay: "border-[#E0A995] bg-[#FAE8E1] text-[#8E351B]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { badgeVariants };
