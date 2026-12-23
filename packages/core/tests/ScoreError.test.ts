import { expect, it } from 'vitest'
import { createScoreError, ScoreError } from '../src/index.js'

it('carries what went wrong and how to fix it', () => {
  const context = { received: 'kazoo', fix: 'Use a kick.', docs: 'https://score.dev' }
  expect(ScoreError('No such instrument', context)).toMatchObject({ name: 'ScoreError', message: 'No such instrument', context })
})

it('keeps the underlying cause', () => {
  const cause = new Error('disk')
  expect(createScoreError('Could not load', cause)).toMatchObject({ name: 'ScoreError', cause })
})
