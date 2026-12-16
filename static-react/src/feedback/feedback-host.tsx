import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useFeedbackStore } from '@/feedback/store'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

const toastTypeClass: Record<string, string> = {
  success: 'border-success/20 bg-success/10 text-success-foreground',
  error: 'border-destructive/20 bg-destructive/10 text-destructive',
  warning: 'border-warning/20 bg-warning/10 text-warning',
  info: 'border-info/20 bg-info/10 text-info',
}

export function FeedbackHost() {
  const { t } = useI18n()
  const toasts = useFeedbackStore((state) => state.toasts)
  const removeToast = useFeedbackStore((state) => state.removeToast)
  const confirm = useFeedbackStore((state) => state.confirm)
  const resolveConfirm = useFeedbackStore((state) => state.resolveConfirm)

  return (
    <>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[70] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'pointer-events-auto rounded-md border px-3 py-2 text-sm shadow-md backdrop-blur',
              toastTypeClass[toast.type] ?? toastTypeClass.info
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <span>{toast.message}</span>
              <Button
                type="button"
                className="text-xs opacity-70 hover:opacity-100"
                onClick={() => removeToast(toast.id)}
                aria-label={t('common.dismissToast')}
              >
                ×
              </Button>
            </div>
          </div>
        ))}
      </div>

      <AlertDialog
        isOpen={confirm.open}
        onOpenChange={(open) => {
          if (!open) resolveConfirm(false)
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line">{confirm.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => resolveConfirm(false)}>
            {confirm.cancelText}
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => resolveConfirm(true)}>
            {confirm.confirmText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialog>
    </>
  )
}
