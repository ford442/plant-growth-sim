/** `GLTFExporter` reads its Blob through a FileReader, which node does not have. Call it in `beforeAll`. */
export function installFileReader(): void {
  class NodeFileReader {
    result: ArrayBuffer | string | null = null
    onloadend: (() => void) | null = null
    readAsArrayBuffer(b: Blob) {
      void b.arrayBuffer().then((r) => {
        this.result = r
        this.onloadend?.()
      })
    }
    readAsDataURL(b: Blob) {
      void b.arrayBuffer().then((r) => {
        let binary = ''
        for (const byte of new Uint8Array(r)) binary += String.fromCharCode(byte)
        this.result = 'data:application/octet-stream;base64,' + btoa(binary)
        this.onloadend?.()
      })
    }
  }
  ;(globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader
}
