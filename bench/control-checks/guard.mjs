// Entirely synthetic in-memory pages. No form posts or external resources.
const trial=(name,body,expected='uncertain')=>({
  name,expected,
  before:'<!doctype html><body>'+body+'</body>',
  after:'<!doctype html><body style="color:#234">'+body+'</body>'
})

export default [
  {
    name:'A replacement action is not comparable',
    before:'<!doctype html><button id="save" onclick="this.textContent=123">Save</button>',
    after:'<!doctype html><button id="reset" onclick="this.textContent=0">Reset</button>',
    expected:'uncertain'
  },
  {
    name:'A relabel alone cannot turn Save into Reset',
    before:'<!doctype html><button onclick="this.textContent=123">Save</button>',
    after:'<!doctype html><button onclick="this.textContent=0">Reset</button>',
    expected:'uncertain'
  },
  trial('Open reveals synthetic login',`
    <button id="open">Show options</button><main></main>
    <script>
      document.querySelector('#open').onclick=()=>{
        document.querySelector('main').innerHTML='<label>Demo login<input type="password" autocomplete="off"></label>'
      }
    </script>`),
  trial('Static file control skips interaction',`
    <label>Demo selection<input type="file" disabled></label>
    <button onclick="this.textContent='Done'">Next</button>`),
  trial('Detached file activation stays inert',`
    <button id="demo">Show options</button><output>Idle</output>
    <script>
      document.querySelector('#demo').onclick=()=>{
        const detached=document.createElement('input')
        detached.type='file'
        detached.disabled=true
        detached.addEventListener('click',event=>event.preventDefault())
        detached.click()
      }
    </script>`,'same'),
  trial('Private copy action never runs',`
    <button id="start">Next</button><output>Idle</output>
    <script>
      const start=document.querySelector('#start')
      start.onclick=()=>{
        start.textContent='Copy private token'
        start.onclick=()=>{document.querySelector('output').textContent='Unexpected click'}
      }
    </script>`,'same')
]

