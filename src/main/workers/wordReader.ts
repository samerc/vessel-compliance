import WordExtractor from 'word-extractor'

// The text of Word files (.doc and .docx), without Word. In its own process: a damaged file must
// not take the app with it. The office's papers are nearly all .doc.

interface Request {
  /** Paths, or the bytes of one file */
  sources: (string | Uint8Array)[]
}
export type WordText = { headers: string; body: string } | { error: string }

const port = (
  process as unknown as {
    parentPort: {
      on: (event: 'message', cb: (e: { data: Request }) => void) => void
      postMessage: (msg: WordText[]) => void
    }
  }
).parentPort

port.on('message', (e) => {
  void Promise.all(
    e.data.sources.map(async (s): Promise<WordText> => {
      try {
        const doc = await new WordExtractor().extract(typeof s === 'string' ? s : Buffer.from(s))
        return { headers: doc.getHeaders({ includeFooters: false }), body: doc.getBody() }
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'It could not be read' }
      }
    })
  ).then((texts) => port.postMessage(texts))
})
