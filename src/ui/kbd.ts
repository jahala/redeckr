import { movePage } from '../core/assembly'
import type { PageRef } from '../core/types'

/** A page held by the keyboard: where it was lifted and where it sits now.
 *  Cancelling moves it from `at` back to `from`, which restores the exact
 *  original order because no other page changes rank in between. */
export type Grip = {
  readonly from: number
  readonly at: number
}

export type KbdState = {
  readonly pages: readonly PageRef[]
  readonly focus: number
  readonly grip: Grip | null
}

export type KbdAction = 'focus' | 'grab' | 'move' | 'drop' | 'cancel' | 'none'

/** `handled` tells the caller to swallow the event (preventDefault) even when
 *  nothing changed — an arrow at the edge must not scroll the board. */
export type KbdStep = {
  readonly state: KbdState
  readonly action: KbdAction
  readonly handled: boolean
}

const EARLIER = new Set(['ArrowLeft', 'ArrowUp'])
const LATER = new Set(['ArrowRight', 'ArrowDown'])
const TOGGLE = new Set([' ', 'Enter'])

function clamp(index: number, last: number): number {
  return Math.min(Math.max(index, 0), last)
}

function stepTarget(key: string, current: number, last: number): number | null {
  if (EARLIER.has(key)) return clamp(current - 1, last)
  if (LATER.has(key)) return clamp(current + 1, last)
  if (key === 'Home') return 0
  if (key === 'End') return last
  return null
}

/** The whole keyboard-reorder grammar, one key at a time: arrows walk focus,
 *  Space/Enter grabs the focused page, arrows then carry it, Space/Enter
 *  drops it, Escape puts it back. Pure — the caller owns focus and rendering. */
export function kbdStep(state: KbdState, key: string): KbdStep {
  const { pages, grip } = state
  const last = pages.length - 1
  if (last < 0) return { state, action: 'none', handled: false }
  const focus = clamp(state.focus, last)

  if (grip === null) {
    const target = stepTarget(key, focus, last)
    if (target !== null) {
      return { state: { ...state, focus: target }, action: 'focus', handled: true }
    }
    if (TOGGLE.has(key)) {
      return {
        state: { ...state, focus, grip: { from: focus, at: focus } },
        action: 'grab',
        handled: true,
      }
    }
    return { state, action: 'none', handled: false }
  }

  const target = stepTarget(key, grip.at, last)
  if (target !== null) {
    if (target === grip.at) return { state, action: 'none', handled: true }
    return {
      state: {
        pages: movePage(pages, grip.at, target),
        focus: target,
        grip: { from: grip.from, at: target },
      },
      action: 'move',
      handled: true,
    }
  }
  if (TOGGLE.has(key)) {
    return {
      state: { ...state, focus: grip.at, grip: null },
      action: 'drop',
      handled: true,
    }
  }
  if (key === 'Escape') {
    return {
      state: { pages: movePage(pages, grip.at, grip.from), focus: grip.from, grip: null },
      action: 'cancel',
      handled: true,
    }
  }
  return { state, action: 'none', handled: false }
}
