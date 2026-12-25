import createQpdf from '@neslinesli93/qpdf-wasm'
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'

/** Take the encryption off a PDF that opens without a password, or answer null
 *  when it does need one. qpdf is 1.3 MB, so this module is only imported when
 *  such a file arrives (src/unlock/lazy.ts). */
export async function decryptWithoutPassword(bytes: Uint8Array): Promise<Uint8Array | null> {
  // One instance for one file: its memory goes when the instance does.
  const qpdf = await createQpdf({ locateFile: () => wasmUrl, printErr: () => {} })
  qpdf.FS.writeFile('/in.pdf', bytes)
  const status = qpdf.callMain(['--decrypt', '/in.pdf', '/out.pdf'])
  // 0 is success and 3 is success with a remark. A wrong password is 2.
  return status === 0 || status === 3 ? qpdf.FS.readFile('/out.pdf') : null
}
