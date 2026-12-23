// Every ordinary preview starts empty. An explicit reopen check can carry
// its synthetic local records into a fresh instance of the same test.
export function setupFrameStorage(view,restored) {
  function memory(persistent) {
    const values = new Map()
    let units = 0
    const methods = {
      get length() { return values.size },
      key(index) { return [...values.keys()][Number(index) >>> 0] ?? null },
      getItem(key) { return values.get(String(key)) ?? null },
      setItem(key, value) {
        key = String(key)
        value = String(value)
        const old = values.get(key)
        const next = units + value.length + (old === undefined ? key.length : -old.length)
        if (next > 524288 || old === undefined && values.size >= 4096) {
          throw new DOMException('Preview storage is full.', 'QuotaExceededError')
        }
        values.set(key, value)
        units = next
      },
      removeItem(key) {
        key = String(key)
        const value = values.get(key)
        if (value === undefined) return
        units -= value.length + key.length
        values.delete(key)
      },
      clear() { values.clear(); units = 0 }
    }
    if(persistent&&Array.isArray(restored)){
      for(const [key,value] of restored)methods.setItem(key,value)
      const each=values.forEach.bind(values)
      const push=Function.call.bind(Array.prototype.push)
      Object.defineProperty(view,'__velaSavePoint',{value:()=>{
        const rows=[]
        each((value,key)=>push(rows,[key,value]))
        return rows
      }})
    }
    return new Proxy(Object.create(null), {
      get(_, key) {
        if (key === Symbol.toStringTag) return 'Storage'
        if (key in methods) return methods[key]
        return values.get(key)
      },
      has: (_, key) => key in methods || values.has(key),
      set(_, key, value) { methods.setItem(key, value); return true },
      deleteProperty(_, key) { methods.removeItem(key); return true },
      ownKeys: () => [...values.keys()].filter(k => !(k in methods)),
      getOwnPropertyDescriptor(_, key) {
        if (values.has(key) && !(key in methods)) return {
          configurable: true, enumerable: true, writable: true, value: values.get(key)
        }
      },
      defineProperty: () => false,
      preventExtensions: () => false
    })
  }
  for (const name of ['localStorage', 'sessionStorage']) {
    try { if (view[name]) continue } catch {}
    try { Object.defineProperty(view, name, { value: memory(name==='localStorage'), configurable: true }) } catch {}
  }
}
