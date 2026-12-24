import './browser-stub'
import { differs, oracleProperty, pass, type Observation } from '@tanstack/oracles'
import fc from 'fast-check'
import { bufToB64, pinMaterial } from '../src/crypto'
import * as db from '../src/db'
import { app, lock, lockUi, unlock } from '../src/state'
import { getSyncView, pauseSync } from '../src/sync/controller'
import { wrapRawKey } from '../src/sync/crypto'
import { SYNC_SETTINGS_KEY, emptySettings } from '../src/sync/types'

// The PIN lock.
//
// `unlock` is the door. The notebook starts locked. A 4 to 8 digit attempt
// opens it only when the digits are the stored PIN. Anything else leaves a
// locked notebook locked. Couple sync stores its key wrapped with that same
// PIN key. After a successful unlock the wrapped key is held; a wrong PIN
// does not unwrap it, and it stays held if the notebook was already open.
//
// ```ts
// await unlock(storedPin) // 'ok', the notebook is unlocked, and the couple key is held
// await unlock(otherPin) // 'bad', and a locked notebook stays locked
// await unlock('') // 'bad'
// await unlock('🍺') // 'bad'
// ```
//
// For every stored PIN and every sequence of at most four attempts, the
// result, the locked flag, and the couple key match a model that knows only
// the stored digits: an attempt unlocks if and only if it is exactly those
// digits. A later wrong attempt does not lock the notebook again; closing it
// is the idle lock and the background lock, which are outside this law.
//
// Authority: README.md Privacy, "Opening the app asks for a PIN." Couple
// sync keeps its passphrase separate and wraps that key with the PIN, so
// unlock can hold it without asking for the passphrase again.
//
// Limits: at most four attempts, so the lockout that starts on the fifth
// wrong PIN is not judged. Histories store 1,000 PBKDF2 iterations; the PIN
// screen stores 210,000. Idle lock and lock-on-hide are not judged. The
// wrapped key is random AES material, and sync has no household and no
// server URL, so these attempts do not talk to Supabase.

const LAW = 'only the stored pin unlocks'
const ITERATIONS = 1_000

type Attempt = { result: 'ok' | 'bad' | 'wait'; unlocked: boolean; hasKey: boolean; hasCoupleKey: boolean }
type History = { secret: string; attempts: string[] }

// The model compares digits. It does not derive a key and it does not read
// the verifier the driver stored.
function model(plan: History): Attempt[] {
  let unlocked = false
  const steps: Attempt[] = []
  for (const pin of plan.attempts) {
    const correct = /^\d{4,8}$/.test(pin) && pin === plan.secret
    if (correct) unlocked = true
    steps.push({ result: correct ? 'ok' : 'bad', unlocked, hasKey: unlocked, hasCoupleKey: unlocked })
  }
  return steps
}

function reachedStates(plan: History): string[] {
  const states = new Set<string>()
  for (const pin of plan.attempts) {
    if (/^\d{4,8}$/.test(pin) && pin === plan.secret) states.add('unlocked')
    else states.add('rejected')
  }
  return [...states]
}

const digitArb = fc.integer({ min: 0, max: 9 })
const pinArb: fc.Arbitrary<string> = fc
  .array(digitArb, { minLength: 4, maxLength: 8 })
  .map(
    (digits) => digits.join(''),
    (pin: unknown) => {
      if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) throw new Error('not a pin')
      return [...pin].map((digit) => Number(digit))
    },
  )
const attemptArb = fc.oneof(
  { weight: 5, arbitrary: pinArb },
  { weight: 1, arbitrary: fc.constant('') },
  { weight: 1, arbitrary: fc.constant('12') },
  { weight: 1, arbitrary: fc.constant('123456789') },
  { weight: 1, arbitrary: fc.constant('🍺') },
)
const historyArb: fc.Arbitrary<History> = fc.record({
  secret: pinArb,
  attempts: fc.array(attemptArb, { minLength: 1, maxLength: 4 }),
})

function attempts(secret: string, pins: string[]): (base: History) => History {
  return () => ({ secret, attempts: pins })
}

function markWrongPinCorrect(trace: ReadonlyArray<Observation>): Observation[] | undefined {
  let applied = false
  const next = trace.map((observation) => {
    if (observation.checkpoint !== 'attempt') return observation
    const value = observation.value as Attempt
    if (value.result === 'bad') applied = true
    return { checkpoint: 'attempt', value: { result: 'ok', unlocked: true, hasKey: true, hasCoupleKey: true } }
  })
  return applied ? next : undefined
}

oracleProperty<History, Attempt[]>({
  id: 'pin-lock',
  owns: ['src/state.ts#unlock', 'src/sync/controller.ts#unlockSync', 'src/sync/crypto.ts#wrapRawKey'],
  law: {
    statement:
      'For every stored PIN and every sequence of at most four attempts, an attempt returns ok and leaves the notebook unlocked, with its key and with the couple key that was wrapped by that PIN, if and only if the attempt is exactly that PIN. Any other attempt leaves a locked notebook locked.',
    authority:
      'README.md Privacy: "Opening the app asks for a PIN." Couple sync encrypts shared rows with a passphrase and stores that key wrapped by the PIN.',
    limits:
      'Sequences stop at four attempts, before the fifth-failure lockout. The stored iteration count here is 1,000; setup() stores 210,000. Idle lock and lock-on-hide are not part of this law. A wrong attempt after a successful one does not lock the notebook again. The wrapped key is random AES material with no household and no server URL, so unlock does not talk to Supabase.',
  },
  histories: {
    arbitrary: historyArb,
    runs: 12,
    fixedSeeds: [1],
    bases: 1,
    states: ['unlocked', 'rejected'],
    constructed: [
      { name: 'correct pin unlocks', enters: ['unlocked'], build: attempts('135790', ['135790']) },
      { name: 'wrong pin stays locked', enters: ['rejected'], build: attempts('135790', ['135791']) },
      { name: 'empty pin stays locked', enters: ['rejected'], build: attempts('135790', ['']) },
      { name: 'emoji pin stays locked', enters: ['rejected'], build: attempts('135790', ['🍺']) },
      { name: 'short pin stays locked', enters: ['rejected'], build: attempts('135790', ['12']) },
      { name: 'long pin stays locked', enters: ['rejected'], build: attempts('135790', ['123456789']) },
      { name: 'wrong pin then the stored pin', enters: ['rejected', 'unlocked'], build: attempts('135790', ['0000', '135790']) },
    ],
  },
  model,
  driver: async (plan, observe) => {
    pauseSync()
    await db.deleteDatabase()
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const { key: pinKey, verifierB64 } = await pinMaterial(plan.secret, salt, ITERATIONS)
    const coupleRaw = crypto.getRandomValues(new Uint8Array(32))
    const wrapped = await wrapRawKey(coupleRaw, pinKey)
    coupleRaw.fill(0)
    app.settings = {
      v: 1,
      saltB64: bufToB64(salt),
      verifierB64,
      iterations: ITERATIONS,
      idleMs: 86_400_000,
      hideLockMs: 0,
      seeded: true,
    }
    app.unlocked = false
    app.key = null
    app.showSecrets = false
    lockUi.waitUntil = 0
    lockUi.mode = 'unlock'
    lockUi.error = ''
    lockUi.pin = ''
    lockUi.firstPin = ''
    lockUi.busy = false
    await db.kvSet('settings', app.settings)
    await db.kvSet(SYNC_SETTINGS_KEY, {
      ...emptySettings(),
      wrappedKeyIv: wrapped.iv,
      wrappedKeyCt: wrapped.ct,
    })
    try {
      for (const state of reachedStates(plan)) observe('reach', state)
      for (const pin of plan.attempts) {
        const result = await unlock(pin)
        observe('attempt', {
          result,
          unlocked: app.unlocked,
          hasKey: app.key !== null,
          hasCoupleKey: getSyncView().hasCoupleKey,
        })
      }
    } finally {
      lock()
    }
  },
  check: (_plan, observations, expected) => {
    const seen = observations.filter((observation) => observation.checkpoint === 'attempt')
    const missing = differs('attempt', LAW, seen.length, expected.length, 'an attempt recorded no result')
    if (missing) return missing
    for (let index = 0; index < expected.length; index += 1) {
      const bad = differs('attempt', LAW, seen[index]?.value, expected[index], 'the lock result differs from the pin')
      if (bad) return bad
    }
    return pass
  },
  calibrations: [
    {
      name: 'treats a wrong pin as correct',
      law: LAW,
      history: { constructed: 'wrong pin stays locked' },
      difference: 'the lock result differs from the pin',
      corrupt: markWrongPinCorrect,
    },
  ],
})
