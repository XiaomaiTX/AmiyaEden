import { Textarea } from '@/components/ui/textarea'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { listMyReplies } from '@/api/generated/client'
import { addMyReply, getMyTicket } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { notifyError, notifySuccess } from '@/feedback/service'
import { useCorpCapability } from '@/hooks/use-corp-capability'
import { useI18n } from '@/i18n'
import type { TicketRecord as TicketItem, TicketReply, TicketStatus } from '@/api/generated/client'

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatTime(value: string | undefined) {
  if (!value) {
    return '-'
  }

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

function statusTone(status: TicketStatus) {
  switch (status) {
    case 'pending':
      return 'bg-warning/10 text-warning'
    case 'in_progress':
      return 'bg-info/10 text-info'
    case 'completed':
      return 'bg-success/10 text-success-foreground'
    default:
      return 'bg-muted text-muted-foreground'
  }
}

function statusLabel(t: ReturnType<typeof useI18n>['t'], status: TicketStatus) {
  return t(`ticketMyTickets.statuses.${status}`)
}

export function TicketDetailPage() {
  const { t } = useI18n()
  const { hasCapability } = useCorpCapability()
  // Replying to a ticket requires `ticket.user.reply`; the route enforces
  // only `ticket.user.create`, so the reply button must gate separately.
  const canReply = hasCapability('ticket.user.reply')
  const params = useParams()
  const ticketId = Number(params.id)
  const invalidId = !Number.isFinite(ticketId) || ticketId <= 0
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ticket, setTicket] = useState<TicketItem | null>(null)
  const [replies, setReplies] = useState<TicketReply[]>([])
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (invalidId) {
      return
    }

    let cancelled = false

    const loadData = async () => {
      setLoading(true)
      setError(null)

      try {
        const [ticketData, replyData] = await Promise.all([
          unwrapContract(getMyTicket(ticketId), 'get my ticket failed'),
          unwrapContract(listMyReplies(ticketId), 'list my ticket replies failed').then(
            (data) => data ?? []
          ),
        ])

        if (!cancelled) {
          setTicket(ticketData)
          setReplies(replyData)
        }
      } catch (caughtError) {
        if (!cancelled) {
          setError(getErrorMessage(caughtError, t('ticket.messages.loadFailed')))
          setTicket(null)
          setReplies([])
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadData()

    return () => {
      cancelled = true
    }
  }, [invalidId, ticketId, t])

  const handleReply = async () => {
    if (!content.trim() || !ticket) {
      return
    }

    setSubmitting(true)
    try {
      await unwrapContract(
        addMyReply(ticket.id, { content: content.trim() }),
        'add my ticket reply failed'
      )
      setContent('')
      const replyData = await unwrapContract(
        listMyReplies(ticket.id),
        'list my ticket replies failed'
      ).then((data) => data ?? [])
      setReplies(replyData)
      notifySuccess(t('ticket.messages.replyAdded'))
    } catch (caughtError) {
      notifyError(getErrorMessage(caughtError, t('ticket.messages.replyFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <h1 className="text-xl font-semibold">{t('ticket.detailTitle')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('ticket.detailSubtitle')}</p>
      </div>

      {invalidId ? (
        <p className="text-sm text-destructive">{t('ticket.messages.invalidId')}</p>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!invalidId && loading ? (
        <p className="text-sm text-muted-foreground">{t('ticket.detailLoading')}</p>
      ) : null}

      {ticket ? (
        <div className="rounded-lg border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                #{ticket.id} {ticket.title}
              </h2>
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                {ticket.description}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={statusTone(ticket.status)}>{statusLabel(t, ticket.status)}</Badge>
            </div>
          </div>

          <div className="mt-4 grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
            <div>
              <span className="font-medium text-foreground">
                {t('ticket.detailFields.createdAt')}:
              </span>{' '}
              {formatTime(ticket.created_at)}
            </div>
            <div>
              <span className="font-medium text-foreground">
                {t('ticket.detailFields.updatedAt')}:
              </span>{' '}
              {formatTime(ticket.updated_at)}
            </div>
          </div>
        </div>
      ) : null}

      <div className="rounded-lg border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t('ticket.replies')}</h2>
          <span className="text-sm text-muted-foreground">{replies.length}</span>
        </div>

        <div className="mt-4 space-y-3">
          {replies.length > 0 ? (
            replies.map((reply) => (
              <article key={reply.id} className="rounded-lg border bg-background p-4">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">
                    {reply.is_internal ? t('ticket.replyInternal') : t('ticket.replyExternal')}
                  </span>
                  <span className="text-muted-foreground">{formatTime(reply.created_at)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{reply.content}</p>
              </article>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">{t('ticket.noReplies')}</p>
          )}
        </div>

        <div className="mt-5 space-y-3">
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('ticket.reply')}</span>
            <Textarea
              className="min-h-28"
              value={content}
              placeholder={t('ticket.replyPlaceholder')}
              onChange={(event) => setContent(event.target.value)}
            />
          </label>

          <Button
            type="button"
            onClick={() => void handleReply()}
            isDisabled={submitting || !content.trim() || !canReply}
          >
            {submitting ? t('ticket.replySubmitting') : t('ticket.replySubmit')}
          </Button>
        </div>
      </div>
    </section>
  )
}
