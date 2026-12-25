/** Extra quarter-turns applied on top of a page's own rotation metadata. */
export type Rotation = 0 | 90 | 180 | 270

export type SourceKind = 'pdf' | 'jpeg' | 'png'

/** One loaded input file. Bytes are kept verbatim so export copies losslessly. */
export type Source = {
  readonly id: string
  readonly name: string
  readonly kind: SourceKind
  readonly bytes: Uint8Array
  readonly pageCount: number
}

/** One entry in the visible page sequence — the single source of truth for
 *  export order. `pageIndex` addresses a page inside its source document. */
export type PageRef = {
  readonly sourceId: string
  readonly pageIndex: number
  readonly rotation: Rotation
}

/** The whole working set: every loaded source plus the page sequence.
 *  Export walks `pages` and nothing else. */
export type Assembly = {
  readonly sources: ReadonlyMap<string, Source>
  readonly pages: readonly PageRef[]
}

/** A file the app refused. `reason` goes on where the name stops, as in
 *  "has a password. Unlock it first, then add it again." */
export type LoadFailure = {
  readonly file: string
  readonly reason: string
}

export type Loaded<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: LoadFailure }
