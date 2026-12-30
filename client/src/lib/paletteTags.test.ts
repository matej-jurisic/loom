import { describe, expect, it } from 'vitest'
import type { GoalSummary } from './types'
import { nextVariant, paletteVariants } from './paletteTags'

const tag = (id: string) => ({ id, name: id })
const goal = (id: string) => ({ id, title: id }) as GoalSummary
const tagIds = (tags: string[], defaultTagIds: string[]) =>
  paletteVariants({ goals: [], usedGoalSets: [], tags: tags.map(tag), defaultTagIds }).map((v) => v.tagIds)
const goalIds = (own: string[], used: string[][]) =>
  paletteVariants({ goals: own.map(goal), usedGoalSets: used.map((s) => s.map(goal)), tags: [], defaultTagIds: [] })
    .map((v) => v.goals.map((g) => g.id))

describe('paletteVariants tags', () => {
  it('starts with the default tags, then each tag alone, then none', () => {
    expect(tagIds(['a', 'b'], ['b'])).toEqual([['b'], ['a'], []])
  })

  it('keeps a multi-tag default whole', () => {
    expect(tagIds(['a', 'b'], ['a', 'b'])).toEqual([['a', 'b'], ['a'], ['b'], []])
  })

  it('has one variant for an activity without tags or goals', () => {
    expect(tagIds([], [])).toEqual([[]])
  })

  it('puts none first when the latest occurrence had no tags', () => {
    expect(tagIds(['a'], [])).toEqual([[], ['a']])
  })
})

describe('nextVariant', () => {
  const variants = (used: string[]) =>
    paletteVariants({ goals: [], usedGoalSets: used.map((id) => [goal(id)]), tags: [], defaultTagIds: [] })

  it('steps on and ends after the last', () => {
    const [dsd, ma, none] = variants(['dsd', '3ma'])
    expect(nextVariant(variants(['dsd', '3ma']), dsd)).toEqual(ma)
    expect(nextVariant(variants(['dsd', '3ma']), none)).toBeNull()
  })

  it('finds the current one after the list was reordered', () => {
    const ma = variants(['dsd', '3ma'])[1]
    expect(nextVariant(variants(['3ma', 'dsd']), ma)?.goals[0].id).toBe('dsd')
  })
})

describe('paletteVariants goals', () => {
  it('steps through the used goals, latest first, then none', () => {
    expect(goalIds([], [['dsd'], ['3ma']])).toEqual([['dsd'], ['3ma'], []])
  })

  it('has one variant when only the activity\'s own goals are used', () => {
    expect(goalIds(['boxing'], [['boxing']])).toEqual([['boxing']])
  })

  it('puts the activity\'s own goals before the used ones', () => {
    expect(goalIds(['a'], [['b'], ['a']])).toEqual([['a'], ['b']])
  })

  it('combines goals with tags', () => {
    expect(paletteVariants({ goals: [], usedGoalSets: [[goal('g')]], tags: [tag('t')], defaultTagIds: ['t'] })
      .map((v) => [v.goals.map((g) => g.id), v.tagIds])).toEqual([[['g'], ['t']], [['g'], []], [[], ['t']], [[], []]])
  })
})
