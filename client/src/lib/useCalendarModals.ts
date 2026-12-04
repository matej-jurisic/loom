import { useState } from 'react'
import type { Activity, Occurrence, OccurrenceRef } from '@/lib/types'

export function useCalendarModals() {
  const [modalOpen, setModalOpen] = useState(false)
  // Bumped on every open so the modal remounts: its form state is seeded once, and a stale seed survives a close.
  const [openCount, setOpenCount] = useState(0)
  const [editingOccurrence, setEditingOccurrence] = useState<Occurrence | undefined>()
  const [defaultStartAt, setDefaultStartAt] = useState<string | undefined>()
  const [defaultEndAt, setDefaultEndAt] = useState<string | undefined>()
  const [focusStartAt, setFocusStartAt] = useState(false)
  const [scheduleMode, setScheduleMode] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailEvent, setDetailEvent] = useState<Occurrence | null>(null)
  const [activityModalOpen, setActivityModalOpen] = useState(false)
  const [editingActivity, setEditingActivity] = useState<Activity | undefined>()
  const [duplicateFromOccurrence, setDuplicateFromOccurrence] = useState<Occurrence | undefined>()
  const [followUpOf, setFollowUpOf] = useState<OccurrenceRef | undefined>()

  function openCreate(startAt?: string, endAt?: string) {
    setFollowUpOf(undefined)
    setDuplicateFromOccurrence(undefined)
    setEditingOccurrence(undefined)
    setDefaultStartAt(startAt)
    setDefaultEndAt(endAt)
    setFocusStartAt(false)
    setScheduleMode(false)
    setModalOpen(true)
    setOpenCount((n) => n + 1)
  }

  function openDuplicate(o: Occurrence) {
    setFollowUpOf(undefined)
    setDetailOpen(false)
    setDetailEvent(null)
    setEditingOccurrence(undefined)
    setDefaultStartAt(undefined)
    setDefaultEndAt(undefined)
    setDuplicateFromOccurrence(o)
    setFocusStartAt(false)
    setScheduleMode(false)
    setModalOpen(true)
    setOpenCount((n) => n + 1)
  }

  function openDetail(o: Occurrence) {
    setDetailEvent(o)
    setDetailOpen(true)
  }

  function openEditActivity(a: Activity) {
    setDetailOpen(false)
    setDetailEvent(null)
    setEditingActivity(a)
    setActivityModalOpen(true)
  }

  function openEdit(o: Occurrence) {
    setFollowUpOf(undefined)
    setDuplicateFromOccurrence(undefined)
    setEditingOccurrence(o)
    setDefaultStartAt(undefined)
    setDefaultEndAt(undefined)
    setFocusStartAt(!o.startAt)
    setScheduleMode(false)
    setModalOpen(true)
    setOpenCount((n) => n + 1)
  }

  function openSchedule(o: Occurrence) {
    setFollowUpOf(undefined)
    setDuplicateFromOccurrence(undefined)
    setEditingOccurrence(o)
    setDefaultStartAt(undefined)
    setDefaultEndAt(undefined)
    setFocusStartAt(true)
    setScheduleMode(true)
    setModalOpen(true)
    setOpenCount((n) => n + 1)
  }

  function openFollowUp(source: OccurrenceRef) {
    setDetailOpen(false)
    setDetailEvent(null)
    setEditingOccurrence(undefined)
    setDuplicateFromOccurrence(undefined)
    setDefaultStartAt(undefined)
    setDefaultEndAt(undefined)
    setFollowUpOf(source)
    setFocusStartAt(false)
    setScheduleMode(false)
    setModalOpen(true)
    setOpenCount((n) => n + 1)
  }

  return {
    openCreate,
    openDuplicate,
    openFollowUp,
    openDetail,
    openEditActivity,
    openEdit,
    openSchedule,
    eventModal: {
      open: modalOpen,
      openCount,
      close: () => setModalOpen(false),
      occurrence: editingOccurrence,
      duplicateFrom: duplicateFromOccurrence,
      focusStartAt,
      defaultStartAt,
      defaultEndAt,
      scheduleOnly: scheduleMode,
      followUpOf,
    },
    detail: {
      open: detailOpen,
      close: () => setDetailOpen(false),
      event: detailEvent,
    },
    activityModal: {
      open: activityModalOpen,
      close: () => setActivityModalOpen(false),
      activity: editingActivity,
    },
  }
}
