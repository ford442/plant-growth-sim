import { describe, expect, it } from 'vitest'
import { en } from './en'
import type { Messages } from './index'
import { chooseLocale } from './locale'

describe('the message catalogue', () => {
  it('picks the locale from ?lang=, then the browser, then English', () => {
    expect(chooseLocale('?lang=en', ['fr-FR'])).toBe('en')
    expect(chooseLocale('?lang=xx', ['en-GB'])).toBe('en')
    expect(chooseLocale('', ['de'])).toBe('en')
  })

  it('makes a missing key a compile error for another locale', () => {
    // `tsc -b` checks this file: were the line below to compile, the unused directive would fail it
    // @ts-expect-error a locale without its lessons
    const partial: Messages = { explain: en.explain, views: en.views }
    expect(partial).toBeDefined()
  })
})
