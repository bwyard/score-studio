import { Bass303, noteHz } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { reason } from '../src/reason.js'

const thrownBy = (run: () => unknown): unknown => {
  try { return run() } catch (error) { return error }
}

describe('reason', () => {
  it('adds the advice an error carries', () => {
    expect(reason(thrownBy(() => noteHz('h9')))).toMatch(/^Invalid note name: "h9"\. Expected format/)
  })

  it('does not repeat advice the message has already', () => {
    expect(reason(thrownBy(() => Bass303().volume(50))).match(/Use a number 0–2/g)).toHaveLength(1)
  })

  it('shows any other error as it is', () => {
    expect(reason(new Error('no'))).toBe('no')
    expect(reason('no')).toBe('no')
  })
})
