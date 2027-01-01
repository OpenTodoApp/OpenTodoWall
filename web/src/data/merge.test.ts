import { describe, expect, it } from 'vitest'
import { merge } from './merge'

describe('two people in one note', () => {
  const was = '# Trip\n[ ] book the boat\n[ ] pack'
  it('keeps what only one of them changed', () => {
    expect(merge(was, was, 'theirs')).toBe('theirs')
    expect(merge(was, 'mine', was)).toBe('mine')
    expect(merge(was, 'same', 'same')).toBe('same')
  })
  it('puts changes to different lines together', () => {
    expect(merge(was, was.replace('[ ] book', '[x] book'), was + '\n[ ] tell Ada')).toBe(
      '# Trip\n[x] book the boat\n[ ] pack\n[ ] tell Ada',
    )
    expect(merge(was, 'Hello\n' + was, '# Trip\n[ ] pack')).toBe('Hello\n# Trip\n[ ] pack')
  })
  it('keeps both where they wrote in the same place', () => {
    expect(merge(was, was + '\nmine', was + '\ntheirs')).toBe(was + '\ntheirs\nmine')
    expect(merge('one', 'one, mine', 'one, theirs')).toBe('one, theirs\none, mine')
    expect(merge('', 'mine', 'theirs')).toBe('theirs\nmine')
  })
  it('does not bring back what one deleted and the other left', () => {
    expect(merge('a\nb\nc', 'a\nc', 'a\nb\nc\nd')).toBe('a\nc\nd')
  })
  it('takes long notes', () => {
    const long = Array.from({ length: 6000 }, (_, i) => `line ${i}`)
    const [mine, theirs] = [long.with(10, 'mine').join('\n'), long.with(5990, 'theirs').join('\n')]
    expect(merge(long.join('\n'), mine, theirs)).toBe(long.with(10, 'mine').with(5990, 'theirs').join('\n'))
  })
})
