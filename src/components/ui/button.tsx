import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-sm hover:brightness-110 active:translate-y-px",
        gold:
          "border border-[#F3C87B] bg-gradient-to-b from-[#E59D36] to-[#C67714] text-[#1E120A] shadow-md hover:brightness-105 active:translate-y-px",
        wood:
          "border border-[#6D4B32] bg-gradient-to-b from-[#4B3220] to-[#322014] text-[#FAF2E1] shadow-sm hover:from-[#5B3D28] hover:to-[#3D2718]",
        secondary:
          "border border-[#D8C3A0] bg-[#EFE0C4] text-[#261810] shadow-xs hover:bg-[#E7D2AE]",
        outline:
          "border border-[#C9AF86] bg-transparent text-[#261810] hover:bg-[#EFE0C4]/70",
        ghost:
          "text-[#261810] hover:bg-[#E6D4B5]/70",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-11 rounded-xl px-6 text-sm",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { buttonVariants };
