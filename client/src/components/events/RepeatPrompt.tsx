import { useQueryClient } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { useRepeatPrompt } from '@/store/repeatPrompt'
import { addNextOccurrence, deleteOccurrence, formatDay } from '@/lib/repeat'

/** The one "add the next one?" dialog, mounted in `AppShell` so it outlives the row or modal that asked. */
export function RepeatPrompt() {
  const qc = useQueryClient()
  const { request, close } = useRepeatPrompt()

  function answer(again: boolean) {
    if (!request) return
    close()
    if (request.action === 'delete') void deleteOccurrence(qc, request.occurrence, again)
    else if (again) addNextOccurrence(qc, request.occurrence)
  }

  return (
    <Modal
      open={!!request}
      onClose={() => answer(false)}
      title="Add the next one?"
      footer={
        <>
          <Button variant="ghost" onClick={() => answer(false)}>No</Button>
          <Button onClick={() => answer(true)}>Add</Button>
        </>
      }
    >
      {request && (
        <p className="text-sm text-muted-foreground">
          {request.occurrence.effectiveTitle}, {formatDay(request.next)}
        </p>
      )}
    </Modal>
  )
}
