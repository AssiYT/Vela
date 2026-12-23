function scenario(name,source,change,broken,style,bug){
  const files=(code,accent)=>({
    'App.jsx':"import React, { useState } from 'react'\nimport './card.css'\n"+code,
    'card.css':'body { margin: 24px; font-family: system-ui; }\nbutton { padding: 12px 20px; border: 0; color: white; background: '+accent+'; }\n'
  })
  return {name,before:files(source,'#303749'),good:files(source,style),bad:files(source.replace(change,broken),style),bug}
}

export default [
  scenario('basket-quantity',`export default function App() {
  const [quantity, setQuantity] = useState(1)
  return <main>
    <h1>Garden gloves</h1>
    <p>Quantity {quantity}</p>
    <button onClick={() => setQuantity(n => n + 1)}>Add pair</button>
  </main>
}
`,'n + 1','n + 2','#146757','Add pair increments the basket by two instead of one. Keep the green button.'),
  scenario('packing-list',`export default function App() {
  const [items, setItems] = useState(['Tent', 'Torch', 'Map'])
  function removeLast() {
    setItems(current => current.slice(0, -1))
  }
  return <main>
    <h1>Packing list</h1>
    <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
    <button disabled={!items.length} onClick={removeLast}>Remove last item</button>
  </main>
}
`,'slice(0, -1)','slice(1)','#74439a','Remove last item drops Tent instead of Map. Keep the purple button.'),
  scenario('route-switch',`export default function App() {
  const [route, setRoute] = useState({ name: 'Forest', miles: 3 })
  function switchRoute() {
    setRoute({ name: 'River', miles: 6 })
  }
  return <main>
    <h1>Today’s walk</h1>
    <p>{route.name} trail, {route.miles} miles</p>
    <button onClick={switchRoute}>Choose river trail</button>
  </main>
}
`,'miles: 6','miles: 3','#164992','Choose river trail changes the name but shows three miles instead of six. Keep the blue button.')
]

