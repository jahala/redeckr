/** The part of zetajs the office thread uses. zetajs ships no types, and UNO
 *  objects are made at run time from LibreOffice's own registry, so they are
 *  `any` here. */
export class ZetaHelperThread {
  readonly zetajs: any
  readonly css: any
  readonly desktop: any
  readonly thrPort: MessagePort
}
