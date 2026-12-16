import type { ReactNode } from 'react'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export function FormDialog({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  closeLabel,
  widthClass = 'w-full sm:max-w-lg',
}: {
  open: boolean
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  closeLabel: string
  widthClass?: string
}) {
  return (
    <Dialog
      closeLabel={closeLabel}
      isOpen={open}
      onOpenChange={(nextOpen) => !nextOpen && onClose()}
      className={cn('w-full', widthClass)}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>
      <div className="space-y-4">{children}</div>
      {footer ? <DialogFooter>{footer}</DialogFooter> : null}
    </Dialog>
  )
}
