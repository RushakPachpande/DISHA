"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none",
        "[-webkit-tap-highlight-color:transparent]",
        "transition-colors duration-150",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "data-[size=default]:h-6.25ata-[size=default]:w-[42px]",
        "data-[size=sm]:h-5 data-[size=sm]:w-9",
        "data-[state=checked]:bg-primary data-[state=unchecked]:bg-input",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full bg-background shadow-[0_1px_2px_rgb(0_0_0/0.28),0_0_0_1px_rgb(0_0_0/0.06)]",
          "transition-transform duration-100 will-change-transform",
          "group-data-[size=default]/switch:size-5.25 group-data-[size=default]/switch:translate-x-0.5",
          "group-data-[size=default]/switch:data-[state=checked]:translate-x-4.75",
          "group-data-[size=sm]/switch:size-4 group-data-[size=sm]/switch:translate-x-0.5",
          "group-data-[size=sm]/switch:data-[state=checked]:translate-x-4.5",
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
