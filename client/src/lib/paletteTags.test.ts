import { describe, expect, it } from 'vitest'
import { paletteTagVariants } from './paletteTags'

const tag = (id: string) => ({ id, name: id })

describe('paletteTagVariants', () => {
  it('starts with the default tags, then each tag alone, then none', () => {
    expect(paletteTagVariants({ tags: [tag('a'), tag('b')], defaultTagIds: ['b'] })).toEqual([['b'], ['a'], []])
  })

  it('keeps a multi-tag default whole', () => {
    expect(paletteTagVariants({ tags: [tag('a'), tag('b')], defaultTagIds: ['a', 'b'] })).toEqual([['a', 'b'], ['a'], ['b'], []])
  })

  it('has one variant for an untagged activity', () => {
    expect(paletteTagVariants({ tags: [], defaultTagIds: [] })).toEqual([[]])
  })

  it('puts none first when the latest occurrence had no tags', () => {
    expect(paletteTagVariants({ tags: [tag('a')], defaultTagIds: [] })).toEqual([[], ['a']])
  })
})
