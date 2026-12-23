// Packages are locked at build time. Project imports are names, never disk
// paths or package-manager arguments. These strings are safe to show in chat.
export const toolkits=Object.freeze({
  'three':{example:"import * as THREE from 'three'",match:/\b(?:three(?:\.js|js)|webgl|3d (?:scene|viewer|model|engine))\b/i},
  'matter-js':{example:"import Matter from 'matter-js'",match:/\b(?:matter[\s.-]?js|2d physics|rigid bod(?:y|ies))\b/i},
  'chart.js/auto':{example:"import Chart from 'chart.js/auto'",match:/\b(?:chart\.?js|charts?|plotting|graphs?|dashboard)\b/i},
  'dayjs':{example:"import dayjs from 'dayjs'",match:/\b(?:day\.?js|calendar|date picker)\b/i},
  'decimal.js':{example:"import Decimal from 'decimal.js'",match:/\b(?:decimal\.?js|decimal precision|precise decimals)\b/i},
  'zod':{example:"import {z} from 'zod'",match:/\b(?:zod|schema validation)\b/i},
  'lucide-react':{example:"import {Search, Plus} from 'lucide-react'",match:/\b(?:lucide(?:-react)?|react icons?)\b/i}
})

export function libraryName(spec){
  if(spec==='chart.js')return 'chart.js/auto'
  if(Object.hasOwn(toolkits,spec))return spec
}

// Keep unrelated coding, general chat, and direct repair prompts identical.
export function toolkitHint(prompt){
  const imports=Object.values(toolkits).filter(t=>t.match.test(prompt)).slice(0,3).map(t=>t.example)
  if(!imports.length)return ''
  return '\nOptional built-in libraries for offline browser apps and Windows exports: '+imports.join('; ')+'. Use only if relevant, in a local JS/TS module (HTML: <script type="module" src="./app.js"></script>) or React. No CDN or installation needed.'
}
