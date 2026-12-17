import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, RotateCcw, Send, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/ActionMenu'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SettingSection, SettingRow } from '@/components/settings/SettingSection'
import { WebhookModal } from '@/components/settings/WebhookModal'
import { webhooksApi } from '@/lib/api'
import { invalidateWebhooks } from '@/lib/invalidate'
import { toastError, useToastStore } from '@/store/toasts'
import type { SaveWebhookRequest, WebhookSubscription } from '@/lib/types'

function status(w: WebhookSubscription): string {
  const parts = [w.url]
  if (w.pendingCount > 0) parts.push(`${w.pendingCount} pending`)
  if (w.failedCount > 0) parts.push(`${w.failedCount} failed`)
  if ((w.pendingCount > 0 || w.failedCount > 0) && w.lastError) parts.push(w.lastError)
  return parts.join(' · ')
}

export function WebhooksSection() {
  const qc = useQueryClient()
  const push = useToastStore((s) => s.push)
  const [editing, setEditing] = useState<WebhookSubscription | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<WebhookSubscription | null>(null)

  const { data: webhooks = [] } = useQuery({ queryKey: ['webhooks'], queryFn: webhooksApi.list })

  const testMutation = useMutation({
    mutationFn: webhooksApi.test,
    onSuccess: (res) => push(res.ok ? 'Test delivered.' : `Test failed: ${res.error}`, res.ok ? 'success' : 'error'),
    onError: (err) => toastError(err),
  })
  const retryMutation = useMutation({
    mutationFn: webhooksApi.retry,
    onSuccess: () => invalidateWebhooks(qc),
    onError: (err) => toastError(err),
  })
  const deleteMutation = useMutation({
    mutationFn: (id: string) => webhooksApi.delete(id),
    onSuccess: () => { setDeleting(null); invalidateWebhooks(qc) },
    onError: (err) => toastError(err),
  })

  async function save(body: SaveWebhookRequest) {
    if (editing) await webhooksApi.update(editing.id, body)
    else await webhooksApi.create(body)
    invalidateWebhooks(qc)
  }

  return (
    <SettingSection label="Webhooks">
      {webhooks.map((w) => {
        const items: ActionMenuEntry[] = [
          { icon: Send, label: 'Send test', onClick: () => testMutation.mutate(w.id) },
          { icon: Pencil, label: 'Edit', onClick: () => setEditing(w) },
        ]
        if (w.failedCount > 0) items.push({ icon: RotateCcw, label: 'Retry failed', onClick: () => retryMutation.mutate(w.id) })
        items.push('separator', { icon: Trash2, label: 'Delete', onClick: () => setDeleting(w), destructive: true })
        return (
          <SettingRow key={w.id} label={w.name} hint={status(w)}>
            <ActionMenu ariaLabel={`Actions for ${w.name}`} items={items} />
          </SettingRow>
        )
      })}
      <div className="flex justify-end px-4 py-3">
        <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" strokeWidth={2} />
          Add webhook
        </Button>
      </div>

      <WebhookModal
        open={creating || editing !== null}
        onClose={() => { setCreating(false); setEditing(null) }}
        webhook={editing ?? undefined}
        onSave={save}
      />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title="Delete webhook"
        message={`Delete "${deleting?.name}"? Anything still queued for it is dropped.`}
        loading={deleteMutation.isPending}
      />
    </SettingSection>
  )
}
