import 'fake-indexeddb/auto'
import { differs, oracleProperty, pass, type Observation } from '@tanstack/oracles'
import fc from 'fast-check'
import * as db from '../src/db'
import type { StoredEntry } from '../src/types'

// The journal store.
//
// `putEntry`, `deleteEntry`, `getEntry`, and `listEntries` are the notebook's
// memory. `applySyncBatch` is how couple sync writes that same store: it
// deletes the named entry ids first, then stores the rows it was given.
// After any mix of writes, edits, deletes, and sync batches, the rows that
// can be read back are exactly the rows a plain Map still holds.
//
// ```ts
// await putEntry(first)
// await deleteEntry(first.id)
// await putEntry(againOnTheSameDay)
// await applySyncBatch({ deleteEntryIds: [againOnTheSameDay.id], putEntries: [rewritten] })
// listEntries() // only rewritten
// getEntry(first.id) // the same row, or nothing when the Map has no such id
// ```
//
// For every sequence of puts, deletes, and sync batches, the rows IndexedDB
// lists and the rows it reads by id are the Map that applied those actions.
// A put replaces the row with that id. A delete removes it, and a later put
// of the same id — including another note on the same calendar day — stores
// the new row. Inside one sync batch the deletes run before the puts, so a
// put of an id that the same batch also deletes is kept. Empty text, emoji,
// and a 20,000-character note are ordinary text.
//
// Authority: README.md Privacy, "Everything is stored in IndexedDB on the device."
// The Map is the independent reading of that promise: a write is still there
// until a delete, and a delete is gone until a later write.
//
// Limits: category cascades (including one inside a sync batch), secret
// encryption, and backup restore are other paths. Tombstones and sync
// settings written beside a batch are not rows in the Map. Listed rows are
// compared as a Map, so this law does not judge order. Generated notes are
// at most 24 graphemes; the long note is one constructed history. Ids are a
// small set so edits and deletes actually collide.

const LAW = 'journal matches the map'
const LONG_TEXT = 'あ'.repeat(20_000)
const CATEGORY_ID = 'notes'

// The long note is a tag in the history, not a 20,000-character value.
// fast-check spends seconds finding a shrink path through a string that long.
// The driver and the model both expand the tag before anything is stored.
type NoteText =
  | { readonly kind: 'sample'; readonly value: string }
  | { readonly kind: 'empty' }
  | { readonly kind: 'emoji' }
  | { readonly kind: 'long' }

type Put = { readonly type: 'put'; readonly id: string; readonly text: NoteText; readonly day: string }
type Delete = { readonly type: 'delete'; readonly id: string }
type Batch = { readonly type: 'batch'; readonly deleteIds: readonly string[]; readonly puts: readonly Put[] }
type Action = Put | Delete | Batch
type History = { readonly actions: readonly Action[] }

type Snapshot = {
  id: string
  categoryId: string
  secret: boolean
  createdAt: number
  updatedAt: number
  pinned: boolean | null
  memo: string | null
  day: string | null
}

type JournalView = {
  failed: false
  listed: number
  byId: Map<string, Snapshot>
  reads: Map<string, Snapshot | null>
} | {
  failed: true
  message: string
}

// The Map applies each action and remembers the record that was written.
// It never reads IndexedDB. `entryFrom` is only the payload of the action.
function renderText(text: NoteText): string {
  if (text.kind === 'sample') return text.value
  if (text.kind === 'empty') return ''
  if (text.kind === 'emoji') return '🍺ひび'
  return LONG_TEXT
}

function entryFrom(action: Put): StoredEntry {
  const stamp = action.day === '' ? 0 : Date.parse(`${action.day}T00:00:00.000Z`)
  return {
    id: action.id,
    categoryId: CATEGORY_ID,
    secret: false,
    createdAt: stamp,
    updatedAt: stamp,
    pinned: false,
    values: { memo: renderText(action.text), at: action.day },
  }
}

function snapshotOf(row: StoredEntry): Snapshot {
  const memo = row.values?.memo
  const day = row.values?.at
  return {
    id: row.id,
    categoryId: row.categoryId,
    secret: row.secret,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    pinned: typeof row.pinned === 'boolean' ? row.pinned : null,
    memo: typeof memo === 'string' ? memo : null,
    day: typeof day === 'string' ? day : null,
  }
}

function actionIds(action: Action): readonly string[] {
  if (action.type === 'batch') return [...action.deleteIds, ...action.puts.map((put) => put.id)]
  return [action.id]
}

// Deletes in a batch are applied before that batch's puts. The Map does not
// read IndexedDB and does not look at tombstones.
function applyAction(book: Map<string, Snapshot>, action: Action): void {
  if (action.type === 'delete') {
    book.delete(action.id)
    return
  }
  if (action.type === 'batch') {
    for (const id of action.deleteIds) book.delete(id)
    for (const put of action.puts) book.set(put.id, snapshotOf(entryFrom(put)))
    return
  }
  book.set(action.id, snapshotOf(entryFrom(action)))
}

function model(plan: History): JournalView[] {
  const book = new Map<string, Snapshot>()
  const ids = [...new Set(plan.actions.flatMap(actionIds))].sort()
  const steps: JournalView[] = []
  for (const action of plan.actions) {
    applyAction(book, action)
    const reads = new Map<string, Snapshot | null>()
    for (const id of ids) reads.set(id, book.get(id) ?? null)
    steps.push({ failed: false, listed: book.size, byId: new Map(book), reads })
  }
  return steps
}

// These are the situations the law calls out. They are decided from the
// actions alone, so a broken store still counts as having been asked.
function forget(id: string, live: Map<string, string>, deletedDay: Map<string, string>): void {
  const day = live.get(id)
  if (day !== undefined) deletedDay.set(id, day)
  live.delete(id)
}

function remember(put: Put, live: Map<string, string>, deletedDay: Map<string, string>, states: Set<string>): void {
  const text = renderText(put.text)
  if (text === '') states.add('empty text')
  if (/[^\u0000-\u007f]/.test(text)) states.add('emoji')
  if (text.length >= 1000) states.add('long text')
  if (live.has(put.id)) states.add('edited')
  if (deletedDay.get(put.id) === put.day) states.add('same-day reentry')
  live.set(put.id, put.day)
}

function reachedStates(actions: readonly Action[]): string[] {
  const states = new Set<string>()
  const live = new Map<string, string>()
  const deletedDay = new Map<string, string>()
  for (const action of actions) {
    if (action.type === 'delete') {
      forget(action.id, live, deletedDay)
      continue
    }
    if (action.type === 'batch') {
      for (const id of action.deleteIds) forget(id, live, deletedDay)
      for (const put of action.puts) remember(put, live, deletedDay, states)
      continue
    }
    remember(action, live, deletedDay, states)
  }
  return [...states]
}

const idArb = fc.constantFrom('a', 'b', 'day', '__proto__')
const dayArb = fc.constantFrom('2026-12-09', '2026-01-01', '')
const textArb: fc.Arbitrary<NoteText> = fc.oneof(
  { weight: 20, arbitrary: fc.record({ kind: fc.constant('sample' as const), value: fc.string({ unit: 'grapheme', maxLength: 24 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('empty' as const) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('emoji' as const) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('long' as const) }) },
)
const putArb: fc.Arbitrary<Put> = fc.record({
  type: fc.constant('put' as const),
  id: idArb,
  text: textArb,
  day: dayArb,
})
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: putArb },
  { weight: 2, arbitrary: fc.record({ type: fc.constant('delete' as const), id: idArb }) },
  {
    weight: 2,
    arbitrary: fc.record({
      type: fc.constant('batch' as const),
      deleteIds: fc.array(idArb, { minLength: 0, maxLength: 3 }),
      puts: fc.array(putArb, { minLength: 0, maxLength: 2 }),
    }),
  },
)
const historyArb: fc.Arbitrary<History> = fc.record({
  actions: fc.array(actionArb, { minLength: 1, maxLength: 8 }),
})

function sameDay(_base: History): History {
  return {
    actions: [
      { type: 'put', id: 'day', text: { kind: 'sample', value: 'first' }, day: '2026-12-09' },
      { type: 'delete', id: 'day' },
      { type: 'put', id: 'day', text: { kind: 'sample', value: 'again' }, day: '2026-12-09' },
    ],
  }
}

function dropReenteredRow(trace: ReadonlyArray<Observation>): Observation[] | undefined {
  const copy = trace.map((observation) => ({ checkpoint: observation.checkpoint, value: observation.value }))
  const last = [...copy].reverse().find((observation) => observation.checkpoint === 'journal')
  if (!last || !last.value || typeof last.value !== 'object') return undefined
  const view = last.value as JournalView
  if (view.failed || view.byId.size === 0) return undefined
  const id = view.byId.keys().next().value
  if (id === undefined) return undefined
  view.byId.delete(id)
  view.listed = view.byId.size
  if (view.reads.has(id)) view.reads.set(id, null)
  return copy
}

oracleProperty<History, JournalView[]>({
  id: 'journal-storage',
  owns: ['src/db.ts#putEntry', 'src/db.ts#deleteEntry', 'src/db.ts#listEntries', 'src/db.ts#getEntry', 'src/db.ts#applySyncBatch'],
  law: {
    statement:
      'For every sequence of puts, deletes, and couple-sync batches, the rows that can be listed and read by id are exactly the rows a Map still holds after the same actions, including an edit, a delete, a same-day write after that delete, empty text, emoji, and a very long note. A sync batch deletes its entry ids before it stores its puts, so a put of an id that the same batch deletes is kept.',
    authority: 'README.md Privacy: "Everything is stored in IndexedDB on the device."',
    limits:
      'Does not judge category deletion, including a category cascade inside a sync batch, secret encryption, or backup restore. Tombstones and sync settings written next to a batch are not part of the map. Sampled notes are at most 24 graphemes. The very long note is 20,000 copies of あ. Row order is not part of the law.',
  },
  histories: {
    arbitrary: historyArb,
    runs: 25,
    fixedSeeds: [1],
    bases: 1,
    states: ['same-day reentry', 'empty text', 'emoji', 'long text', 'edited'],
    constructed: [
      { name: 'same-day reentry after delete', enters: ['same-day reentry'], build: sameDay },
      {
        name: 'sync batch keeps a same-day rewrite',
        enters: ['same-day reentry'],
        build: (): History => ({
          actions: [
            { type: 'put', id: 'day', text: { kind: 'sample', value: 'first' }, day: '2026-12-09' },
            {
              type: 'batch',
              deleteIds: ['day'],
              puts: [{ type: 'put', id: 'day', text: { kind: 'sample', value: 'again' }, day: '2026-12-09' }],
            },
          ],
        }),
      },
      {
        name: 'empty text',
        enters: ['empty text'],
        build: (): History => ({ actions: [{ type: 'put', id: 'a', text: { kind: 'empty' }, day: '2026-12-09' }] }),
      },
      {
        name: 'emoji',
        enters: ['emoji'],
        build: (): History => ({ actions: [{ type: 'put', id: 'b', text: { kind: 'emoji' }, day: '2026-01-01' }] }),
      },
      {
        name: 'long text',
        enters: ['long text'],
        build: (): History => ({ actions: [{ type: 'put', id: 'a', text: { kind: 'long' }, day: '' }] }),
      },
      {
        name: 'edit',
        enters: ['edited'],
        build: (): History => ({
          actions: [
            { type: 'put', id: 'a', text: { kind: 'sample', value: 'one' }, day: '2026-12-09' },
            { type: 'put', id: 'a', text: { kind: 'sample', value: 'two' }, day: '2026-12-09' },
          ],
        }),
      },
    ],
  },
  model,
  driver: async (plan, observe) => {
    await db.deleteDatabase()
    for (const state of reachedStates(plan.actions)) observe('reach', state)
    const ids = [...new Set(plan.actions.flatMap(actionIds))].sort()
    for (const action of plan.actions) {
      try {
        if (action.type === 'delete') await db.deleteEntry(action.id)
        else if (action.type === 'batch') {
          await db.applySyncBatch({
            deleteEntryIds: [...action.deleteIds],
            deleteCategoryIds: [],
            putCategories: [],
            putEntries: action.puts.map(entryFrom),
            tombstones: [],
          })
        } else await db.putEntry(entryFrom(action))
        const rows = await db.listEntries()
        const byId = new Map<string, Snapshot>()
        for (const row of rows) byId.set(row.id, snapshotOf(row))
        const reads = new Map<string, Snapshot | null>()
        for (const id of ids) {
          const row = await db.getEntry(id)
          reads.set(id, row ? snapshotOf(row) : null)
        }
        const view: JournalView = { failed: false, listed: rows.length, byId, reads }
        observe('journal', view)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'error'
        observe('journal', { failed: true, message })
        return
      }
    }
  },
  check: (_plan, observations, expected) => {
    const seen = observations.filter((observation) => observation.checkpoint === 'journal')
    const missing = differs('journal', LAW, seen.length, expected.length, 'a write or delete recorded no snapshot')
    if (missing) return missing
    for (let index = 0; index < expected.length; index += 1) {
      const bad = differs('journal', LAW, seen[index]?.value, expected[index], 'the stored rows differ from the map')
      if (bad) return bad
    }
    return pass
  },
  calibrations: [
    {
      name: 'drops the reentered row',
      law: LAW,
      history: { constructed: 'same-day reentry after delete' },
      corrupt: dropReenteredRow,
    },
  ],
})
