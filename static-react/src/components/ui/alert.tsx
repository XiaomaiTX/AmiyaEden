import type * as React from 'react'

import { cn } from '@/lib/utils'

type AlertVariant = 'info' | 'success' | 'warning' | 'destructive'

const alertVariantClass: Record<AlertVariant, string> = {
  info: 'border-info/30 bg-info/10 text-info',
  success: 'border-success/20 bg-success/5 text-success-foreground',
  warning: 'border-warning/30 bg-warning/10 text-warning',
  destructive: 'border-destructive/20 bg-destructive/5 text-destructive',
}

function Alert({
  className,
  variant = 'destructive',
  children,
  ...props
}: React.ComponentProps<'div'> & { variant?: AlertVariant }) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(
        'rounded-none border px-4 py-3 text-sm',
        alertVariantClass[variant],
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export { Alert }
export type { AlertVariant }