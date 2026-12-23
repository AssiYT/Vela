// Shared by Studio and local page checks. Keep this selector browser-safe.
export const componentPath = /^(?:src\/)?App\.(?:[jt]sx|js)$/
export function entryFile(files, canBuild) {
  const html = files.find(p => /^index\.html?$/i.test(p)) ||
    files.filter(p => /\.html?$/i.test(p)).sort((a,b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0]
  if (html || !canBuild) return html
  const component = files.find(p => componentPath.test(p))
  const hasReactFiles = component || files.some(p => /\.[jt]sx$/i.test(p))
  for (const base of ['src/main', 'main', 'src/index', 'index']) {
    for (const ext of hasReactFiles ? ['tsx', 'jsx', 'ts', 'js', 'mjs'] : ['tsx', 'jsx']) {
      if (files.includes(base + '.' + ext)) return base + '.' + ext
    }
  }
  return component
}
