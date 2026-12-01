import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeCue, ThemeMessageRule, ThemeSetArgs, ThemeStyle } from 'claude-code'

import { makeColors } from './make-colors.js'
import { sceneSvg } from './scene'

// Turns longer than this earn the "task done" sound. Shorter answers stay silent.
const LONG_TASK_MS = 60_000
const SCENE = 'office'

// True while Claude is working: the office staff are busy.
const working = atom({ plugin: 'mayan-office', key: 'working' } as const, false, { shape: 'working-1' })

// ---------- colors: obsidian, earth and jade, dark only ----------
const { theme: colors, problems } = makeColors({
  label: 'Mayan Office',
  only: 'dark',
  roles: { accent: '#2fb3a3', danger: '#c8452f', success: '#7fae3a', warning: '#d9a23a', pro: '#a466b0' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#14100c',
        'surface-1': '#1a1510',
        'surface-2': '#201a14',
        'surface-3': '#262018',
        'text-primary': '#f0e6d2',
        'text-secondary': '#cfc1a6',
        'text-muted': '#a8987d',
      },
    },
  },
})

// ---------- message style: carved stone tablets, stepped corners ----------
// A 48-unit tile; the 12-unit corners keep their steps, the middle stretches.
const STEPPED = 'M6 0H42V3H45V6H48V42H45V45H42V48H6V45H3V42H0V6H3V3H6Z'
const INNER = 'M7 3H41V6H44V42H41V45H7V42H4V6H7Z'
const FRET_TL = 'M6 6H11V7H7V11H6Z M8 8H10V10H8Z'
const FRET_BR = 'M37 41H42V37H41V40H37Z M38 38H40V40H38Z'

const tablet = (face: `#${string}`, line: `#${string}`, mark: `#${string}`, text: `#${string}`): ThemeMessageRule => ({
  color: text,
  backgroundColor: face,
  padding: 16,
  paddingX: 18,
  shadow: { y: 3, blur: 10, color: '#00000066' },
  fill: {
    vector: {
      viewBox: 48,
      slice: 12,
      paths: [
        { d: STEPPED, color: face },
        { d: INNER, strokeWidth: 1, color: line },
        { d: FRET_TL, color: mark },
        { d: FRET_BR, color: mark },
      ],
    },
  },
})

const STYLE: ThemeStyle = {
  Text: { fontFamily: ['sans'], fontSize: 15, lineHeight: 23 },
  Heading: { color: '#e0b04a', fontWeight: 'semibold', letterSpacing: 1 },
  // the person's messages: obsidian and cochineal with gold lines
  UserMessage: tablet('#2a1611', '#8a6424', '#9c3a26', '#f3e6cf'),
  // Claude's replies: deep jade stone
  AssistantMessage: tablet('#13201b', '#2f7d5b', '#8a6424', '#ebe3d0'),
  ToolUse: { color: '#cfc1a6', fontFamily: ['mono'], backgroundColor: '#17130f', borderColor: '#3a2e22', radius: 2, paddingX: 8 },
}

// ---------- sounds (the app synthesizes them; no audio files) ----------
// A breathy clay-flute whistle with a low jaguar growl: "message received".
const JAGUAR_FLUTE: ThemeCue = {
  layers: [
    { wave: 'white', gain: 0.1, attack: 0.03, release: 0.35, filter: { type: 'bandpass', hz: 2400, to: 1500 } },
    { wave: 'triangle', notes: ['E6', 'B5'], step: 0.14, glide: -3, attack: 0.03, release: 0.45, gain: 0.32, tremolo: { hz: 7, depth: 0.35 } },
    { wave: 'saw', notes: ['E3'], glide: -3, attack: 0.02, release: 0.3, gain: 0.07, filter: { type: 'lowpass', hz: 500 }, tremolo: { hz: 24, depth: 0.7 } },
  ],
  reverb: 0.3,
}
// Bells over a low hum and a rain-stick rustle: "the long task is done".
const MYSTIC_DONE: ThemeCue = {
  layers: [
    { wave: 'bell', notes: ['D5', 'A5', 'F5', 'D6'], step: 0.28, release: 2.2, gain: 0.3 },
    { wave: 'sine', notes: ['D3', 'A3'], attack: 0.3, release: 2.5, gain: 0.18 },
    { wave: 'crackle', attack: 0.4, release: 1.5, gain: 0.07, filter: { type: 'highpass', hz: 3000 } },
  ],
  reverb: 0.5,
}

const BASE: ThemeSetArgs = {
  // No blur: the message cards are solid, so the office can stay crisp behind them.
  backdrop: { scene: SCENE, glass: { blur: 0, tint: '#120d0a', opacity: 0.2 } },
  overrideColorScheme: 'dark',
  colors,
}

let doneArmed = false
let longTimer: { cancel: () => void } | undefined

// Sets the whole look. A build that refuses `sound` or `style` gets the rest.
async function applyLook($: EngineInterface, withDone: boolean): Promise<void> {
  const sound = { cues: withDone ? { send: JAGUAR_FLUTE, done: MYSTIC_DONE } : { send: JAGUAR_FLUTE } }
  const tries: ThemeSetArgs[] = [{ ...BASE, style: STYLE, sound }, { ...BASE, style: STYLE }, BASE]

  for (const look of tries) {
    try {
      const set = await $.theme.set(look)

      if (!set.isDrawn) {
        $.ui.log(`mayan-office: theme not drawn: ${set.reason}`)
      }
      doneArmed = withDone && look.sound !== undefined

      return
    } catch (error) {
      $.ui.log(`mayan-office: theme refused, trying a smaller look: ${String(error)}`)
    }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))

    if (unpainted !== undefined) {
      $.ui.log(`mayan-office: ${unpainted}`)
    }
    await update($, working, () => false)
    await applyLook($, false)

    return next(e)
  })

  // Claude starts: everyone gets to work. A minute in, arm the "done" sound.
  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      return next(e)
    }
    longTimer?.cancel()

    if (doneArmed) {
      await applyLook($, false)
    }
    await update($, working, () => true)
    longTimer = $.clock.after(LONG_TASK_MS, () => {
      void applyLook($, true)
    })

    return next(e)
  })

  // Claude finishes: the office settles down.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      return next(e)
    }
    longTimer?.cancel()
    longTimer = undefined
    await update($, working, () => false)

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== SCENE) {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)
    const isWorking = await read($, working)

    // The lighting shader plays over the office on desktop; elsewhere the Svg shows alone.
    return (
      <Shader module="./lights.ts" values={{ work: isWorking ? 1 : 0 }}>
        <Svg
          source={sceneSvg(isWorking)}
          alt={isWorking
            ? 'A 16-bit Mayan office at work: a feathered warrior on the phone, a woman filing, papers handed over, a scribe typing, two women carrying papers and water.'
            : 'A quiet 16-bit Mayan office at night, a pyramid in the window.'}
          isInteractive
        />
      </Shader>
    )
  })
}
