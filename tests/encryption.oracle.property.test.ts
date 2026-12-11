import { b64ToBytes, decryptJson, encryptJson, importAesKey, openWithPassphrase, sealWithPassphrase } from '../src/crypto'
import { coupleKeyFromPassphrase, openSyncPayload, sealSyncPayload } from '../src/sync/crypto'
import { differs, oracleProperty, pass, violation, type Observation } from '@tanstack/oracles'
import fc from 'fast-check'
import type { Entry } from '../src/types'

// Sealing a note.
//
// Secret records use `encryptJson` / `decryptJson`. A backup file uses
// `sealWithPassphrase` / `openWithPassphrase`. Couple sync seals the same
// kind of note with `sealSyncPayload` / `openSyncPayload` under a key derived
// from the shared passphrase. Each path has to give the text back to the key
// that sealed it, and none may give it to anyone else or leave it readable
// in the stored blob.
//
// ```ts
// const sealed = await encryptJson(text, key)
// decryptJson(sealed.iv, sealed.ct, key) // text
// decryptJson(sealed.iv, sealed.ct, otherKey) // does not return text
// JSON.stringify(sealed).includes(text) // false for emoji and for long text
//
// const file = await sealWithPassphrase(text, passphrase, 1000)
// openWithPassphrase(file, passphrase) // text
// openWithPassphrase(file, passphrase + '!') // does not return text
//
// const shared = await sealSyncPayload({ v: 1, kind: 'entry', entry }, coupleKey)
// openSyncPayload(shared.iv, shared.ct, coupleKey) // the same memo
// openSyncPayload(shared.iv, shared.ct, otherCoupleKey) // does not return it
// ```
//
// For every text, decrypt(encrypt(text)) is that text, with the same key,
// with the same backup passphrase, and with the same couple-sync key. A
// different key or passphrase does not return it. When the text is at least
// 4 characters, or contains a character outside ASCII, none of the stored
// blobs contain the text.
//
// Authority: README.md Privacy, "Categories marked シークレット are encrypted
// with AES-GCM", "Backup files are a single JSON blob encrypted with a
// separate passphrase", and couple sync "rows are encrypted in the browser
// with a passphrase the server never sees." tests/crypto.test.ts already
// requires a stored secret record not to contain its memo, and a wrong
// backup passphrase to fail.
//
// Limits: these histories use 1,000 PBKDF2 iterations so the check finishes.
// The app's real backups, PIN, and couple-sync setup use 210,000. The law is
// about the round trip and secrecy, not the iteration count. A couple
// passphrase shorter than 8 characters is rejected, so those histories seal
// the sync payload with a fixed longer passphrase. The backup seal still uses
// the passphrase as given. Substring leakage is not judged for ASCII shorter
// than 4 characters, because a short string can show up inside base64 by
// chance. Lone surrogates are outside the generated texts. The backup
// screen's 8-character minimum is enforced before these functions run.

const LAW = 'sealed text stays secret'
const ITERATIONS = 1_000
const LONG_TEXT = 'あ'.repeat(20_000)

// Same tag as the journal law: the history stays small, and both the model
// and the driver expand `long` to the 20,000-character note before sealing.
type NoteText =
  | { readonly kind: 'sample'; readonly value: string }
  | { readonly kind: 'empty' }
  | { readonly kind: 'emoji' }
  | { readonly kind: 'long' }

type Outcome = { status: 'text'; text: string } | { status: 'rejected'; name: string }
type BlobView = { inJson: boolean; inBytes: boolean; nonEmpty: boolean }
type SealView = {
  roundTrip: Outcome
  wrongKey: Outcome
  stored: BlobView
  passphraseRoundTrip: Outcome
  wrongPassphrase: Outcome
  sealed: BlobView
  coupleRoundTrip: Outcome
  coupleWrong: Outcome
  coupleStored: BlobView
}
type History = { text: NoteText; passphrase: string }

function renderText(text: NoteText): string {
  if (text.kind === 'sample') return text.value
  if (text.kind === 'empty') return ''
  if (text.kind === 'emoji') return '🍺ひび'
  return LONG_TEXT
}

// The owed answers are the text itself and "the other secret does not reveal
// it". Nothing here calls the cipher.
function model(plan: History): SealView {
  const revealed: Outcome = { status: 'text', text: renderText(plan.text) }
  const hidden: BlobView = { inJson: false, inBytes: false, nonEmpty: true }
  return {
    roundTrip: revealed,
    wrongKey: { status: 'rejected', name: 'OperationError' },
    stored: hidden,
    passphraseRoundTrip: revealed,
    wrongPassphrase: { status: 'rejected', name: 'PassphraseError' },
    sealed: hidden,
    coupleRoundTrip: revealed,
    coupleWrong: { status: 'rejected', name: 'OperationError' },
    coupleStored: hidden,
  }
}

// A wrong key may throw or return something else. Either one keeps the text.
// Predicting the exact error name would restate the implementation.
function yieldedPlaintext(outcome: Outcome, text: string): boolean {
  return outcome.status === 'text' && outcome.text === text
}

function leakageChecked(text: string): boolean {
  return text.length >= 4 || /[^\u0000-\u007f]/.test(text)
}

function latin1(bytes: Uint8Array): string {
  let text = ''
  const size = 0x8000
  for (let index = 0; index < bytes.length; index += size) {
    text += String.fromCharCode(...bytes.subarray(index, index + size))
  }
  return text
}

function bytesContain(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  return latin1(haystack).includes(latin1(needle))
}

function blobView(serialized: string, ciphertextB64: string, text: string): BlobView {
  let inBytes = false
  try {
    inBytes = bytesContain(b64ToBytes(ciphertextB64), new TextEncoder().encode(text))
  } catch {
    inBytes = true
  }
  return {
    inJson: text.length > 0 && serialized.includes(text),
    inBytes,
    nonEmpty: ciphertextB64.length > 0,
  }
}

async function reveal(read: () => Promise<unknown>): Promise<Outcome> {
  try {
    const value = await read()
    return { status: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }
  } catch (error) {
    return { status: 'rejected', name: error instanceof Error ? error.name : 'Error' }
  }
}

function reachedStates(text: string): string[] {
  const states: string[] = []
  if (text === '') states.push('empty')
  if (/[^\u0000-\u007f]/.test(text)) states.push('emoji')
  if (text.length >= 1000) states.push('long')
  return states
}

const textArb: fc.Arbitrary<NoteText> = fc.oneof(
  { weight: 20, arbitrary: fc.record({ kind: fc.constant('sample' as const), value: fc.string({ unit: 'grapheme', maxLength: 24 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('empty' as const) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('emoji' as const) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('long' as const) }) },
)
const passphraseArb = fc.oneof(
  { weight: 8, arbitrary: fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 16 }) },
  { weight: 1, arbitrary: fc.constant('') },
  { weight: 1, arbitrary: fc.constant('correct phrase') },
)
const historyArb: fc.Arbitrary<History> = fc.record({ text: textArb, passphrase: passphraseArb })

function withText(text: NoteText): (base: History) => History {
  return (base) => ({ text, passphrase: base.passphrase.length > 0 ? base.passphrase : 'correct phrase' })
}

function corruptRoundTrip(trace: ReadonlyArray<Observation>): Observation[] | undefined {
  const seal = trace.find((observation) => observation.checkpoint === 'seal')
  if (!seal) return undefined
  const view = seal.value as SealView
  return trace.map((observation) =>
    observation.checkpoint === 'seal'
      ? { checkpoint: 'seal', value: { ...view, roundTrip: { status: 'text', text: `${view.roundTrip.status === 'text' ? view.roundTrip.text : ''}x` } } }
      : observation,
  )
}

function corruptCoupleLeak(trace: ReadonlyArray<Observation>): Observation[] | undefined {
  const seal = trace.find((observation) => observation.checkpoint === 'seal')
  if (!seal) return undefined
  const view = seal.value as SealView
  return trace.map((observation) =>
    observation.checkpoint === 'seal'
      ? { checkpoint: 'seal', value: { ...view, coupleStored: { ...view.coupleStored, inJson: true, inBytes: true } } }
      : observation,
  )
}

function corruptLeak(trace: ReadonlyArray<Observation>): Observation[] | undefined {
  const seal = trace.find((observation) => observation.checkpoint === 'seal')
  if (!seal) return undefined
  const view = seal.value as SealView
  return trace.map((observation) =>
    observation.checkpoint === 'seal'
      ? { checkpoint: 'seal', value: { ...view, stored: { ...view.stored, inJson: true, inBytes: true } } }
      : observation,
  )
}

oracleProperty<History, SealView>({
  id: 'sealed-text',
  owns: [
    'src/crypto.ts#encryptJson',
    'src/crypto.ts#decryptJson',
    'src/crypto.ts#sealWithPassphrase',
    'src/crypto.ts#openWithPassphrase',
    'src/sync/crypto.ts#coupleKeyFromPassphrase',
    'src/sync/crypto.ts#sealSyncPayload',
    'src/sync/crypto.ts#openSyncPayload',
  ],
  law: {
    statement:
      'For every text, decrypt(encrypt(text)) is that text with the same key, with the same backup passphrase, and with the same couple-sync key. A different key or passphrase does not return the text. When the text is at least 4 characters or contains a non-ASCII character, none of the stored blobs contain the text.',
    authority:
      'README.md Privacy: secret categories are "encrypted with AES-GCM", a backup is "a single JSON blob encrypted with a separate passphrase", and couple sync "rows are encrypted in the browser with a passphrase the server never sees."',
    limits:
      'Histories pass 1,000 PBKDF2 iterations; production backups and couple-sync setup use 210,000. A couple passphrase shorter than 8 characters is rejected by coupleKeyFromPassphrase, so those histories seal the sync payload with a fixed longer passphrase; the backup seal still uses the passphrase as given. ASCII shorter than 4 characters is not checked for an accidental base64 substring. Lone surrogates and the backup screen\'s 8-character minimum are outside this law. A wrong key may reject or return other data; only returning the plaintext breaks the law.',
  },
  histories: {
    arbitrary: historyArb,
    runs: 15,
    fixedSeeds: [1],
    bases: 1,
    states: ['empty', 'emoji', 'long'],
    constructed: [
      { name: 'empty text', enters: ['empty'], build: withText({ kind: 'empty' }) },
      { name: 'emoji', enters: ['emoji'], build: withText({ kind: 'emoji' }) },
      { name: 'long text', enters: ['long'], build: withText({ kind: 'long' }) },
    ],
  },
  model,
  driver: async (plan, observe) => {
    const text = renderText(plan.text)
    for (const state of reachedStates(text)) observe('reach', state)
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)))
    const other = await importAesKey(crypto.getRandomValues(new Uint8Array(32)))
    let stored: BlobView = { inJson: false, inBytes: false, nonEmpty: false }
    let roundTrip: Outcome = { status: 'rejected', name: 'not-sealed' }
    let wrongKey: Outcome = { status: 'rejected', name: 'not-sealed' }
    try {
      const sealed = await encryptJson(text, key)
      const serialized = JSON.stringify(sealed)
      stored = blobView(serialized, sealed.ct, text)
      roundTrip = await reveal(() => decryptJson(sealed.iv, sealed.ct, key))
      wrongKey = await reveal(() => decryptJson(sealed.iv, sealed.ct, other))
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error'
      roundTrip = { status: 'rejected', name }
      wrongKey = { status: 'rejected', name }
    }
    let sealedBlob: BlobView = { inJson: false, inBytes: false, nonEmpty: false }
    let passphraseRoundTrip: Outcome = { status: 'rejected', name: 'not-sealed' }
    let wrongPassphrase: Outcome = { status: 'rejected', name: 'not-sealed' }
    try {
      const file = await sealWithPassphrase(text, plan.passphrase, ITERATIONS)
      const parsed = JSON.parse(file) as { ct?: unknown }
      const ciphertext = typeof parsed.ct === 'string' ? parsed.ct : ''
      sealedBlob = blobView(file, ciphertext, text)
      passphraseRoundTrip = await reveal(() => openWithPassphrase(file, plan.passphrase))
      wrongPassphrase = await reveal(() => openWithPassphrase(file, `${plan.passphrase}!`))
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error'
      passphraseRoundTrip = { status: 'rejected', name }
      wrongPassphrase = { status: 'rejected', name }
    }
    let coupleStored: BlobView = { inJson: false, inBytes: false, nonEmpty: false }
    let coupleRoundTrip: Outcome = { status: 'rejected', name: 'not-sealed' }
    let coupleWrong: Outcome = { status: 'rejected', name: 'not-sealed' }
    const coupleRaw: Uint8Array[] = []
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16))
      const phrase = plan.passphrase.length >= 8 ? plan.passphrase : 'couple-phrase'
      const couple = await coupleKeyFromPassphrase(phrase, salt, ITERATIONS)
      const otherCouple = await coupleKeyFromPassphrase(`${phrase}!`, salt, ITERATIONS)
      coupleRaw.push(couple.raw, otherCouple.raw)
      const entry: Entry = {
        id: 'note',
        categoryId: 'notes',
        createdAt: 1,
        updatedAt: 1,
        pinned: false,
        values: { memo: text },
      }
      const shared = await sealSyncPayload({ v: 1, kind: 'entry', entry }, couple.key)
      coupleStored = blobView(JSON.stringify(shared), shared.ct, text)
      coupleRoundTrip = await reveal(async () => {
        const opened = await openSyncPayload(shared.iv, shared.ct, couple.key)
        if (opened.kind !== 'entry') return opened
        return opened.entry.values.memo
      })
      coupleWrong = await reveal(async () => {
        const opened = await openSyncPayload(shared.iv, shared.ct, otherCouple.key)
        if (opened.kind !== 'entry') return opened
        return opened.entry.values.memo
      })
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error'
      coupleRoundTrip = { status: 'rejected', name }
      coupleWrong = { status: 'rejected', name }
    } finally {
      for (const raw of coupleRaw) raw.fill(0)
    }
    const view: SealView = {
      roundTrip,
      wrongKey,
      stored,
      passphraseRoundTrip,
      wrongPassphrase,
      sealed: sealedBlob,
      coupleRoundTrip,
      coupleWrong,
      coupleStored,
    }
    observe('seal', view)
  },
  check: (plan, observations, expected) => {
    const text = renderText(plan.text)
    const seen = observations.find((observation) => observation.checkpoint === 'seal')
    if (!seen) return violation('seal', 'the driver recorded no ciphertext', LAW)
    const view = seen.value as SealView
    const roundTrip = differs('seal', LAW, view.roundTrip, expected.roundTrip, 'decrypt(encrypt(text)) was not the text')
    if (roundTrip) return roundTrip
    const opened = differs(
      'seal',
      LAW,
      view.passphraseRoundTrip,
      expected.passphraseRoundTrip,
      'open(seal(text)) was not the text',
    )
    if (opened) return opened
    const shared = differs('seal', LAW, view.coupleRoundTrip, expected.coupleRoundTrip, 'open(seal(sync payload)) was not the text')
    if (shared) return shared
    if (yieldedPlaintext(view.wrongKey, text)) {
      return violation('seal', 'a wrong key returned the plaintext', LAW, { actual: view.wrongKey, expected: 'not the plaintext' })
    }
    if (yieldedPlaintext(view.wrongPassphrase, text)) {
      return violation('seal', 'a wrong passphrase returned the plaintext', LAW, {
        actual: view.wrongPassphrase,
        expected: 'not the plaintext',
      })
    }
    if (yieldedPlaintext(view.coupleWrong, text)) {
      return violation('seal', 'a wrong couple key returned the plaintext', LAW, {
        actual: view.coupleWrong,
        expected: 'not the plaintext',
      })
    }
    if (!view.stored.nonEmpty || !view.sealed.nonEmpty || !view.coupleStored.nonEmpty) {
      return violation('seal', 'the ciphertext was empty', LAW, {
        actual: { stored: view.stored.nonEmpty, sealed: view.sealed.nonEmpty, couple: view.coupleStored.nonEmpty },
        expected: { stored: true, sealed: true, couple: true },
      })
    }
    if (leakageChecked(text) && (view.stored.inJson || view.stored.inBytes)) {
      return violation('seal', 'the AES ciphertext contains the plaintext', LAW, {
        actual: view.stored,
        expected: { inJson: false, inBytes: false },
      })
    }
    if (leakageChecked(text) && (view.sealed.inJson || view.sealed.inBytes)) {
      return violation('seal', 'the sealed backup contains the plaintext', LAW, {
        actual: view.sealed,
        expected: { inJson: false, inBytes: false },
      })
    }
    if (leakageChecked(text) && (view.coupleStored.inJson || view.coupleStored.inBytes)) {
      return violation('seal', 'the couple-sync ciphertext contains the plaintext', LAW, {
        actual: view.coupleStored,
        expected: { inJson: false, inBytes: false },
      })
    }
    return pass
  },
  calibrations: [
    {
      name: 'returns the wrong plaintext',
      law: LAW,
      history: { constructed: 'emoji' },
      difference: 'decrypt(encrypt(text)) was not the text',
      corrupt: corruptRoundTrip,
    },
    {
      name: 'claims the ciphertext contains the plaintext',
      law: LAW,
      history: { constructed: 'long text' },
      difference: 'the AES ciphertext contains the plaintext',
      corrupt: corruptLeak,
    },
    {
      name: 'claims the couple-sync ciphertext contains the plaintext',
      law: LAW,
      history: { constructed: 'long text' },
      difference: 'the couple-sync ciphertext contains the plaintext',
      corrupt: corruptCoupleLeak,
    },
  ],
})
