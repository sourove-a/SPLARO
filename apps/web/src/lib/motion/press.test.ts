import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pressScaleFor } from './press'

const PHONE_AREA = 390 * 844

describe('pressScaleFor', () => {
  it('lets small controls dip visibly', () => {
    assert.equal(pressScaleFor(48, 42, PHONE_AREA), 0.96)
    assert.equal(pressScaleFor(96, 54, PHONE_AREA), 0.96)
  })

  it('keeps wide controls and cards to a few pixels of travel', () => {
    assert.equal(pressScaleFor(358, 52, PHONE_AREA), 0.986)
    assert.equal(pressScaleFor(170, 300, PHONE_AREA), 0.983)
  })

  it('never presses something too big to read as a button', () => {
    assert.equal(pressScaleFor(390, 700, PHONE_AREA), null)
    assert.equal(pressScaleFor(1200, 80, PHONE_AREA), null)
  })

  it('ignores elements with no box', () => {
    assert.equal(pressScaleFor(0, 0, PHONE_AREA), null)
    assert.equal(pressScaleFor(Number.NaN, 20, PHONE_AREA), null)
  })
})
