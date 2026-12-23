export const interactions = [
  {
    task:'Command menu navigation',
    prompt:'Fix keyboard navigation in our command menu. ArrowDown and ArrowUp should cycle through visible, enabled items and wrap at either end. With no valid current item, Down starts at the first available item and Up at the last. Home and End go straight to those endpoints. Navigation returns null if none are available. Other keys leave the current ID alone. Keep the menu data unchanged.',
    files:{
      'menu.js':`// Items have unique string IDs and optional hidden and disabled booleans.
// current is an ID or null. Return the next highlighted ID or null.
export function navigate(items, current, key) {
  const index = items.findIndex(item => item.id === current)
  return items[index + (key === 'ArrowDown' ? 1 : -1)]?.id ?? null
}
`
    },
    tests:`import { navigate } from './menu.js'
const items=frozen([{id:'h',hidden:true},{id:'a'},{id:'b',disabled:true},
  {id:'c'},{id:'d',hidden:true},{id:'e'},{id:'f',disabled:true}])
expect(navigate(items,'a','ArrowDown'),'c','skip disabled item')
expect(navigate(items,'e','ArrowUp'),'c','skip hidden item')
expect(navigate(items,'e','ArrowDown'),'a','forward wrap')
expect(navigate(items,'a','ArrowUp'),'e','backward wrap')
expect(navigate(items,null,'ArrowUp'),'e','start from the bottom')
expect(navigate(items,'b','ArrowDown'),'a','disabled current item')
expect(navigate(items,'missing','ArrowDown'),'a','removed current item')
expect(navigate(items,'c','Home'),'a','first enabled item')
expect(navigate(items,'c','End'),'e','last enabled item')
expect(navigate(items,'b','Enter'),'b','unrelated key leaves ID alone')
expect(navigate(frozen([{id:'x',disabled:true}]),'x','ArrowDown'),null,'no available item')
expect(navigate([],null,'Home'),null,'empty menu')`
  },
  {
    task:'Two-handle price filter',
    prompt:'Fix dragging on our price range filter. Snap the dragged handle to the nearest allowed price, counting steps from min. At equal distance choose the higher price. Keep the value inside the limits and at least one full step away from the stationary handle. Never move the other handle. Return the original state object when nothing changes. Otherwise preserve all other fields and leave the input unchanged.',
    files:{
      'prices.js':`// handle is 'low' or 'high'. raw is the pointer price and may be fractional.
// min, max and step are integers, step > 0. max, low and high are on the
// grid starting at min. The initial range is valid.
export function drag(state, handle, raw) {
  return {...state, [handle]: Math.round(raw / state.step) * state.step}
}
`
    },
    tests:`import { drag } from './prices.js'
const s=frozen({min:3,max:53,step:5,low:13,high:38,currency:'EUR'})
expect(drag(s,'low',21),{...s,low:23},'grid starts at the minimum')
expect(drag(s,'high',40.5),{...s,high:43},'tie goes up')
expect(drag(s,'low',-20),{...s,low:3},'minimum')
expect(drag(s,'high',90),{...s,high:53},'maximum')
const narrow=frozen(drag(s,'low',52))
expect(narrow,{...s,low:33},'do not push upper handle')
expect(drag(s,'high',1),{...s,high:18},'do not push lower handle')
verify(drag(s,'low',12.1)===s,'same snapped value keeps identity')
verify(drag(narrow,'high',12)===narrow,'no room to narrow further')
expect(drag(frozen(drag(s,'high',25)),'low',45),{...s,high:23,low:18},'consecutive drags')`
  },
  {
    task:'Checkout wizard',
    prompt:'Fix our checkout wizard when customers switch delivery methods or clear their cart. Visible steps start with cart, then shipping for physical goods or pickup for collection, neither for a digital order. Include payment only when cents is positive. Review always comes last. For a state update, recompute steps using the new cart. Keep the current step if still visible. Otherwise jump to the nearest earlier step in the old flow that survives. Preserve unrelated state and avoid mutation.',
    files:{
      'flow.js':`// cart = {method:'ship'|'collect'|'digital', cents:nonnegative integer}
// Return step IDs from 'cart', 'shipping', 'pickup', 'payment', 'review'.
export function steps(cart) {
  return ['cart','shipping','payment','review']
}
`,
      'checkout.js':`import { steps } from './flow.js'
// state.cart is the old cart, state.current is a valid step ID in that flow.
// Replace state.cart with nextCart and update state.current.
export function updateCart(state, nextCart) {
  const current = steps(nextCart).includes(state.current) ? state.current : 'cart'
  return {...state, cart:nextCart, current}
}
`
    },
    tests:`import { steps } from './flow.js'
import { updateCart } from './checkout.js'
const ship=frozen({method:'ship',cents:100})
const collect=frozen({method:'collect',cents:50})
const free=frozen({method:'ship',cents:0})
const online=frozen({method:'digital',cents:0})
expect(steps(collect),['cart','pickup','payment','review'],'collection has pickup')
expect(steps(online),['cart','review'],'free digital order')
expect(steps(ship),['cart','shipping','payment','review'],'standard shipping')
expect(steps(free),['cart','shipping','review'],'free physical order')
const state=frozen({cart:ship,current:'payment',coupon:'SAVE'})
expect(updateCart(state,free),{...state,cart:free,current:'shipping'},'nearest surviving earlier step')
expect(updateCart(state,collect),{...state,cart:collect},'payment still visible')
expect(updateCart(state,online),{...state,cart:online,current:'cart'},'two previous steps disappear')
const pickup=frozen({cart:collect,current:'pickup',coupon:'SAVE'})
expect(updateCart(pickup,ship),{...pickup,cart:ship,current:'cart'},'new shipping step was absent in previous flow')
expect(updateCart(frozen({...state,current:'review'}),online),{...state,current:'review',cart:online},'keep review selected')`
  },
  {
    task:'Notification stack',
    prompt:'Fix our notification stack so up to three toasts are visible and the rest wait in arrival order. Push adds a toast at the end, but an existing ID should have its entire toast replaced in place, even if waiting. Closing removes that ID wherever it is and fills any visible gap from the front of the queue. Closing a missing ID must return the original state object. Preserve other state and never mutate inputs.',
    files:{
      'toasts.js':`// state has visible and waiting arrays. Toast IDs are unique strings.
// Each toast contains id and any other display fields. State starts valid.
export function push(state, toast) {
  return {...state, visible: [...state.visible, toast]}
}

export function close(state, id) {
  return {...state, visible: state.visible.filter(t=>t.id!==id)}
}
`
    },
    tests:`import { push, close } from './toasts.js'
const [a,b,c,d,e]='abcde'.split('').map(id=>frozen({id,text:id,icon:'info'}))
const state=frozen({visible:[a,b,c],waiting:[d],position:'left'})
const full=frozen(push(state,e))
expect(full,{...state,waiting:[d,e]},'overflow joins queue')
const changed=frozen({id:'d',text:'done'})
const next=frozen(push(full,changed))
expect(next,{...state,waiting:[changed,e]},'replace pending item in place')
expect(close(next,'b'),{...state,visible:[a,c,changed],waiting:[e]},'promote oldest waiting item')
expect(close(next,'d'),{...state,waiting:[e]},'close queued item')
const updated=frozen({id:'a',text:'new'})
expect(push(state,updated),{...state,visible:[updated,b,c]},'replace entire toast in place')
verify(close(state,'missing')===state,'no-op close keeps identity')
const initial=frozen({visible:[],waiting:[],position:'right'})
expect(push(initial,a),{...initial,visible:[a]},'first notification')
expect(close(frozen(push(initial,a)),'a'),initial,'return to empty')`
  },
  {
    task:'Pixel art fill',
    prompt:'Fix the paint bucket in our pixel editor. From the selected cell, recolor only the connected region of its original color. Connections run up, down, left and right. Diagonals do not count. Keep the original grid intact. Return the original grid object if the starting point is outside the grid or already has the requested color. Keep the fill export and return a grid.',
    files:{
      'paint.js':`// Nonempty rectangular rows of nonnegative integer palette indices.
// row and column are zero-based integer coordinates. The replacement is a palette index.
export function fill(grid, row, column, replacement) {
  const original = grid[row]?.[column]
  return grid.map(line=>line.map(color=>color===original?replacement:color))
}
`
    },
    tests:`import { fill } from './paint.js'
const grid=frozen([[1,1,7,1],[1,7,1,1],[1,1,7,1]])
expect(fill(grid,0,0,2),[[2,2,7,1],[2,7,1,1],[2,2,7,1]],'diagonal and disconnected cells')
expect(fill(grid,2,3,0),[[1,1,7,0],[1,7,0,0],[1,1,7,0]],'move up and left with zero paint')
expect(fill(grid,1,1,9),[[1,1,7,1],[1,9,1,1],[1,1,7,1]],'one isolated pixel')
expect(fill(frozen([[0,0,0],[0,0,0]]),0,1,3),[[3,3,3],[3,3,3]],'fill a region containing a cycle')
expect(fill(frozen([[2,3,2,2]]),0,2,7),[[2,3,7,7]],'one horizontal row')
expect(fill(frozen([[1],[1],[2]]),1,0,0),[[0],[0],[2]],'one vertical column')
verify(fill(grid,2,3,1)===grid,'identical color is a no-op')
verify(fill(grid,-1,0,4)===grid && fill(grid,0,4,0)===grid && fill(grid,3,0,0)===grid,'outside coordinates')`
  },
  {
    task:'Greenhouse alert',
    prompt:'Our temperature alert flickers near the threshold. In the normal state, turn it on after two consecutive readings at or above high. Once active, clear it after two consecutive readings at or below low. A reading that fails the current condition resets the streak. A missing reading also breaks the streak without changing the alert. Reset the streak on every transition. Preserve the other fields and leave the previous state unchanged.',
    files:{
      'monitor.js':`// state includes active (boolean), streak (0 or 1) and numeric low < high.
// reading is a number or null. Return the updated state.
export function observe(state, reading) {
  return {...state, active:reading>=state.high}
}
`
    },
    tests:`import { observe } from './monitor.js'
const normal=frozen({active:false,streak:0,low:15,high:20,room:'west'})
const active=frozen({...normal,active:true})
const first=frozen(observe(normal,20))
expect(first,{...normal,streak:1},'one high reading is insufficient')
expect(observe(first,21),active,'two highs trigger the alert')
expect(observe(first,19),normal,'neutral reading breaks the streak')
expect(observe(first,null),normal,'missing reading breaks the streak')
expect(observe(active,19),active,'remain active between thresholds')
const cooling=frozen(observe(active,15))
expect(cooling,{...active,streak:1},'low boundary counts')
expect(observe(cooling,0),normal,'zero is a real reading')
expect(observe(cooling,null),active,'missing reading never clears alert')
expect(observe(cooling,20),active,'rebound resets low streak')
expect([21,21,15,16,12,10,20].reduce((s,r)=>observe(frozen(s),r),normal),{...normal,streak:1},'multiple full transitions')`
  }
]
