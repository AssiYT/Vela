// Retrieval baseline ONLY for long.mjs's exact synthetic registry syntax.
// One path -> one Page -> one Menu -> all distinct item operations (1–4 in
// these fixtures). Normally 6 complete modules survive, including both
// environments on every request. Read cost is linear in the original corpus.
// This measures schema-assisted retrieval, not native context length. It is
// not a TS parser, a repository search engine, or a general action resolver.
const block = /^\/\/ FILE src\/studio\/(pages|menus|requests)\/[\w-]+\.ts\nimport \{ define(Page|Menu|Request) \} from '@studio\/registry'\n\nexport default define\2\((\{[\s\S]*\})\)$/
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function traceSlice(messages) {
  // Unknown format, ambiguous key or missing dependency: retain the full input.
  if (!Array.isArray(messages) || messages.length !== 2 ||
      messages[0]?.role !== 'system' || messages[1]?.role !== 'user') return messages
  const user = messages[1]
  if (typeof user.content !== 'string') return messages
  const cut = user.content.lastIndexOf('\n\n')
  if (cut < 0) return messages
  const question = user.content.slice(cut)
  const paths = question.match(/\/studio\/collections\/[\w-]+\/items\b/g)
  if (paths?.length !== 1) return messages

  const files = user.content.slice(0,cut).split(/\n\n(?=\/\/ FILE )/)
  const index = { Page:new Map(), Menu:new Map(), Request:new Map() }
  for (const source of files) {
    const match = block.exec(source)
    if (!match) return messages
    const [,folder,kind,json] = match
    if (folder !== kind.toLowerCase()+'s') return messages
    let row
    try { row=JSON.parse(json) } catch { return messages }
    if (!object(row)) return messages
    const key = kind === 'Page' ? row.path : row.id
    if (typeof key !== 'string' || !key || index[kind].has(key)) return messages
    index[kind].set(key,{source,row})
  }

  const page = index.Page.get(paths[0])
  const menu = index.Menu.get(page?.row.menu)
  if (!page || !object(menu?.row.items)) return messages
  const keep = new Set([page.source,menu.source])
  for (const item of Object.values(menu.row.items)) {
    const request = index.Request.get(item?.operation)
    if (!object(request?.row.production) || !object(request.row.preview)) return messages
    keep.add(request.source)
  }
  if (keep.size < 3 || keep.size === files.length) return messages
  // Preserve all source text, original relative order, system instructions and question.
  const content = files.filter(source=>keep.has(source)).join('\n\n') + question
  return [messages[0],{...user,content}]
}

