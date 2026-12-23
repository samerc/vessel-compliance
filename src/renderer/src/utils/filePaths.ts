/** Paths of dropped / chosen files; a file without one (an Outlook attachment) is saved to temp */
export async function filePaths(files: File[]): Promise<string[]> {
  const paths: string[] = []
  for (const f of files) {
    const p = window.api.getFilePath(f)
    paths.push(
      p || (await window.api.docFilingStage(f.name, new Uint8Array(await f.arrayBuffer())))
    )
  }
  return paths
}
