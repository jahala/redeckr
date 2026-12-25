import { expect, it } from 'vitest'
import { raiseLimit } from '../src/engine/memory'

const LIMITS = [...Buffer.from('\x03env\x06memory\x02\x03', 'latin1'), 0x80, 0x80, 1, 0x80, 0x80, 1]

/** Send bytes through in pieces of `size`, and put what comes out together. */
async function through(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array> {
  const pieces = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size))
      controller.close()
    },
  })
  return new Uint8Array(await new Response(pieces.pipeThrough(raiseLimit())).arrayBuffer())
}

it('changes the one byte that holds the upper limit, however the file is cut up', async () => {
  const file = Uint8Array.from({ length: 200_000 }, (_, index) => index % 251)
  file.set(LIMITS, 15_370)
  const wanted = file.slice()
  wanted[15_370 + LIMITS.length - 1] = 2
  for (const size of [999, 15_375, 70_000, 200_000]) expect(await through(file, size)).toEqual(wanted)
  expect(await through(file.slice(0, 20_000), 999), 'a short file').toEqual(wanted.slice(0, 20_000))
})

it('refuses an engine that is built another way', async () => {
  await expect(through(new Uint8Array(100_000), 5_000)).rejects.toThrow('does not ask for memory')
})
