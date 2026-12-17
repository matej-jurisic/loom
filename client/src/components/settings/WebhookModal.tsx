import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { inputCls } from '@/components/ui/input'
import { GoalPicker } from '@/components/goals/GoalPicker'
import { activitiesApi, categoriesApi, goalsApi, tagsApi, ApiError } from '@/lib/api'
import { useSeedOnOpen } from '@/lib/useSeedOnOpen'
import type { SaveWebhookRequest, WebhookSubscription } from '@/lib/types'

interface WebhookModalProps {
  open: boolean
  onClose: () => void
  webhook?: WebhookSubscription
  onSave: (body: SaveWebhookRequest) => Promise<void>
}

export function WebhookModal({ open, onClose, webhook, onSave }: WebhookModalProps) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState('')
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [goalIds, setGoalIds] = useState<string[]>([])
  const [activityIds, setActivityIds] = useState<string[]>([])
  const [tagIds, setTagIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: categoriesApi.list, enabled: open })
  const { data: goals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list(), enabled: open })
  const { data: activities = [] } = useQuery({ queryKey: ['activities'], queryFn: () => activitiesApi.list(), enabled: open })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: tagsApi.list, enabled: open })

  useSeedOnOpen(open, webhook, () => {
    setName(webhook?.name ?? '')
    setUrl(webhook?.url ?? '')
    setSecret('')
    setCategoryIds(webhook?.categoryIds ?? [])
    setGoalIds(webhook?.goalIds ?? [])
    setActivityIds(webhook?.activityIds ?? [])
    setTagIds(webhook?.tagIds ?? [])
    setError('')
  })

  async function handleSave() {
    if (!name.trim()) { setError('Name is required.'); return }
    if (!url.trim()) { setError('URL is required.'); return }
    if (!webhook && !secret.trim()) { setError('Secret is required.'); return }
    setSaving(true)
    try {
      await onSave({
        name: name.trim(), url: url.trim(), secret: secret.trim() || null,
        categoryIds, goalIds, activityIds, tagIds,
      })
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.')
    } finally {
      setSaving(false)
    }
  }

  const label = 'text-sm font-medium text-foreground'

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={webhook ? 'Edit Webhook' : 'New Webhook'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} loading={saving}>{webhook ? 'Save' : 'Add Webhook'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="webhook-name" className={label}>Name</label>
        <input id="webhook-name" autoFocus={!webhook} value={name}
          onChange={(e) => { setName(e.target.value); setError('') }} className={inputCls} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="webhook-url" className={label}>URL</label>
        <input id="webhook-url" type="url" value={url} placeholder="https://"
          onChange={(e) => { setUrl(e.target.value); setError('') }} className={inputCls} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="webhook-secret" className={label}>Secret</label>
        <input id="webhook-secret" type="password" autoComplete="off" value={secret}
          placeholder={webhook ? 'Unchanged' : ''}
          onChange={(e) => { setSecret(e.target.value); setError('') }} className={inputCls} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={label}>Categories</span>
        <GoalPicker noun="category" goals={categories.map((c) => ({ id: c.id, title: c.name }))}
          value={categoryIds} onChange={setCategoryIds} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={label}>Goals</span>
        <GoalPicker goals={goals} value={goalIds} onChange={setGoalIds} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={label}>Activities</span>
        <GoalPicker noun="activity" goals={activities.filter((a) => a.kind === 'activity')}
          value={activityIds} onChange={setActivityIds} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={label}>Tags</span>
        <GoalPicker noun="tag" goals={tags.map((t) => ({ id: t.id, title: t.name }))}
          value={tagIds} onChange={setTagIds} />
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </Modal>
  )
}
