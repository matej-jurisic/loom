import { create } from 'zustand'
import type { Occurrence } from '@/lib/types'

/**
 * After a done, skip or delete of a repeating occurrence, `RepeatPrompt` asks whether to add the next one.
 * A delete is held until it is answered: the server makes the copy from the occurrence before removing it.
 */
export interface RepeatPromptRequest {
  occurrence: Occurrence
  next: Date
  action: 'done' | 'skipped' | 'delete'
}

interface RepeatPromptState {
  request: RepeatPromptRequest | null
  ask: (request: RepeatPromptRequest) => void
  close: () => void
}

export const useRepeatPrompt = create<RepeatPromptState>((set) => ({
  request: null,
  ask: (request) => set({ request }),
  close: () => set({ request: null }),
}))
