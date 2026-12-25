/** The parts of @neslinesli93/qpdf-wasm this app uses. The types it ships leave
 *  out `printErr` and `writeFile`. */
declare module '@neslinesli93/qpdf-wasm' {
  export interface Qpdf {
    callMain(args: string[]): number
    readonly FS: {
      writeFile(path: string, data: Uint8Array): void
      readFile(path: string): Uint8Array
    }
  }
  export default function createQpdf(options: {
    locateFile: () => string
    printErr: (line: string) => void
  }): Promise<Qpdf>
}
