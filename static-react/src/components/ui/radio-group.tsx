"use client"

import {
  Radio as RadioPrimitive,
  RadioGroup as RadioGroupPrimitive,
  composeRenderProps,
  type RadioGroupProps,
  type RadioProps,
} from "react-aria-components"

import { cn } from "@/lib/utils"

function RadioGroup({ className, ...props }: RadioGroupProps) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn("grid gap-2", className)}
      {...props}
    />
  )
}

function Radio({ className, children, ...props }: RadioProps) {
  return (
    <RadioPrimitive
      data-slot="radio"
      className={cn(
        "flex cursor-pointer items-center gap-2 outline-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-focus-visible:ring-3 data-focus-visible:ring-ring/50",
        className
      )}
      {...props}
    >
      {composeRenderProps(children, (children, { isSelected }) => (
        <>
          <span
            data-slot="radio-indicator"
            className="grid size-4 shrink-0 place-content-center rounded-full border border-input transition-colors"
          >
            <span
              data-slot="radio-indicator-dot"
              className={cn(
                "size-2 rounded-full bg-primary transition-transform",
                isSelected ? "scale-100" : "scale-0"
              )}
            />
          </span>
          {children}
        </>
      ))}
    </RadioPrimitive>
  )
}

export { Radio, RadioGroup }