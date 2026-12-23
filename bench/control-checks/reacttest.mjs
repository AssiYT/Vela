function sample(name,helper,component,feature,regression,bug){
  const before={
    'App.jsx':`import React, {useState} from 'react'
import {update} from './rules'
export default function App(){
  ${component}
}
`,
    'rules.ts':helper+'\n'
  }
  const good={...before,'App.jsx':before['App.jsx'].replace(...feature)}
  const bad={...good,'rules.ts':helper.replace(...regression)+'\n'}
  return {name,before,good,bad,bug}
}

export default [
  sample('Bike rental',
    'export function update(hours:number,delta:number){return Math.max(0,hours+delta)}',
    `const [hours,setHours]=useState(1)
  return <main>
    <h1>Bike rental</h1>
    <p>Five dollars per hour</p>
    <button onClick={()=>setHours(h=>update(h,1))}>Add hour</button>
    <button onClick={()=>setHours(h=>update(h,-1))}>Remove hour</button>
    <output>Hours: {hours}</output>
  </main>`,
    ['</output>','</output><p>Rental cost: ${hours*5}</p>'],
    ['hours+delta','hours-delta'],
    'Add hour reduces the rental from one hour to zero instead of increasing it to two.'),

  sample('Focus lamp',
    'export const update=(lit:boolean)=>!lit',
    `const [lit,setLit]=useState(false)
  return <main>
    <h1>Reading light</h1>
    <button onClick={()=>setLit(update)}>Toggle lamp</button>
    <output>Light: {lit?'On':'Off'}</output>
  </main>`,
    ['<h1>Reading light</h1>',`<h1>Reading light</h1>
    <button onClick={()=>setLit(false)}>All lights off</button>`],
    ['!lit','lit'],
    'Toggle lamp leaves the reading light off.'),

  sample('Market basket',
    `export function update(items:string[],fruit:string){
  if(items.includes(fruit))return items.filter(item=>item!==fruit)
  return [...items,fruit]
}`,
    `const [items,setItems]=useState([])
  const pick=fruit=>setItems(list=>update(list,fruit))
  return <main>
    <h1>Pick your fruit</h1>
    <button onClick={()=>pick('Pear')}>Toggle pear</button>
    <button onClick={()=>pick('Plum')}>Toggle plum</button>
    <output>Basket: {items.join(', ')||'Empty'}</output>
  </main>`,
    ['</output>','</output><p>Fruit count: {items.length}</p>'],
    ['item!==fruit','item===fruit'],
    'Toggle pear, then plum, then pear again. The basket should contain only Plum but retains Pear.')
]

