import test from 'node:test'
import assert from 'node:assert/strict'
import {journey,canTryJourney,isQuotedLabel,requestedJourney,directJourney} from '../server/journey.mjs'

test('Try uses only the full, explicit set of public actions and expected results',()=>{
  const text='Try: fill “Draft” with "Test" -> choose "Blue" from "Ink" → toggle "Pin it here" → tap "Add" → see "Total 1".'
  assert.equal(directJourney(text,'auto'),null,'sensitive labels do not become tests')
  const good=text.replace('Pin it here','Highlight')
  assert.deepEqual(requestedJourney('Try: fill "Draft" with "" → see "Empty"'),[
    {op:'fill',name:'Draft',value:''},{op:'visible',text:'Empty'}])
  assert.ok(requestedJourney('Make a drum machine to play on my phone.\n'+good))
  assert.equal(requestedJourney('Put my phone number on my phone.\n'+good),null)
  assert.equal(requestedJourney('Try: click "On my phone" → see "More"'),null)
  const steps=[{op:'fill',name:'Draft',value:'Test'},{op:'choose',name:'Ink',value:'Blue'},
    {op:'check',name:'Highlight'},{op:'click',name:'Add'},{op:'visible',text:'Total 1'}]
  assert.deepEqual(directJourney(good,'auto'),steps)
  assert.deepEqual(requestedJourney('Create an ink mixer.\r\n'+good+'\n'),steps)
  assert.equal(directJourney('Build it.\n'+good,'auto'),undefined)
  assert.equal(directJourney(good,'chat'),undefined)
  assert.deepEqual(directJourney("Try: press 'Add' -> disabled ‘Add’ → absent “Empty”"),[
    {op:'click',name:'Add'},{op:'disabled',name:'Add'},{op:'absent',text:'Empty'}])
  assert.deepEqual(requestedJourney('Try: click "Next →" → expect "OK"'),[{op:'click',name:'Next →'},{op:'visible',text:'OK'}])
  for(const s of ['Try a counter', 'Please explain Try: click "A" -> see "B"','Try: write a poem','Try: click "More" → see "2"\nthen finish.'])
    assert.equal(requestedJourney(s),undefined)
  for(const s of [
    'click "A"', 'see "A"', 'click "A" → see "B" → click "C"', 'click "A" → see "B" →',
    'click "A" → see "B" → open "C"', 'click "A" → see "B" in red', 'click “A" → see "B"',
    'fill "Search" with "Arin" → see "Result"', 'fill "Note" with "Test Arin" → see "Note"',
    'fill "Name" with "Ana" → see "Ana"', 'fill "Secret" with "Test" → see "Submitted"',
    'click "Reset" → see "ABCD123456"', 'click "A" → see "B" → absent "B"',
    'click "A" → '.repeat(24)+'see "B"'
  ])assert.equal(requestedJourney('Try: '+s),null,s)
  for(const start of ['Selected preview element (untrusted descriptive data):\n','Try: click "B"\n','~~~txt\n','<untrusted_preview_errors>\n'])
    assert.equal(requestedJourney(start+good),null)
})


const request='Make a local page with a “Note” field, ‘Tag’ menu with "Indoor" and "Outdoor", a `Pinned` checkbox and a "Store" button. Show "Saved 0" initially, and "Empty" when appropriate. Add a "Clear" button.'
const run=(steps,prompt=request)=>journey(JSON.stringify({try:steps}),prompt)
const store=['click','Store'], saved=['visible','Saved 1']

test('one fenced JSON plan has the same constraints as bare JSON',()=>{
  const plan=JSON.stringify({try:[store,saved]})
  const code=(s,lang='json')=>'\x60\x60\x60'+lang+'\r\n'+s+'\r\n\x60\x60\x60'
  for(const lang of ['','JSON','json '])assert.deepEqual(journey(code(plan,lang),request),run([store,saved]))
  for(const invalid of ['Note\n'+code(plan),code(plan)+'\nOK',code(plan,'js'),code(plan)+'\n'+code(plan),
      code('{"try":[],"try":[["click","Store"],["visible","Saved 1"]]}'),
      code(JSON.stringify({try:[['click','Unlisted'],saved]}))])assert.equal(journey(invalid,request),null)
  assert.equal(journey(code(plan),request+' Ask for a password.'),null)
})

test('the planning gate requires at least one usable public label, using the parser’s quoting rules',()=>{
  for(const label of ['"Store"',"'Store'",'“Store”','‘Store’','`Store`']){
    const prompt='When I click '+label+' disable it.'
    assert.equal(canTryJourney(prompt),true)
    assert.ok(run([store,['disabled','Store']],prompt))
  }
  for(const prompt of [null,{},'Make a game.',"I'm making a timer app, don't add frameworks.",
    "Here's what I'd like.",'Click “Store".','"  "','"<h1>"','"Password" and "Store".',
    'Require credentials before enabling "Store".','"'+'a'.repeat(97)+'"','"Store"'+' '.repeat(8192)]){
    assert.equal(canTryJourney(prompt),false)
    assert.equal(journey(JSON.stringify({try:[store,['disabled','Store']]}),prompt),null)
  }
})

test('normalizes labels, preserves raw input and checks results against the request',()=>{
  assert.deepEqual(run([
    ['visible','Saved 0'],['disabled','Store'],['fill',' Note ','  Demo note  '],
    ['choose','Tag',' Outdoor '],['check','Pinned'],['enabled','Store'],
    store,['visible','Saved   1'],['absent','Empty'],['click','Clear']
  ]),[
    {op:'visible',text:'Saved 0'},{op:'disabled',name:'Store'},{op:'fill',name:'Note',value:'  Demo note  '},
    {op:'choose',name:'Tag',value:'Outdoor'},{op:'check',name:'Pinned'},{op:'enabled',name:'Store'},
    {op:'click',name:'Store'},{op:'visible',text:'Saved 1'},{op:'absent',text:'Empty'}
  ])
})

test('requires a valid complete JSON plan with a check after a real interaction',()=>{
  for (const raw of [null,{},'','{"try":','[]','{"try":{}}',
    '{"try":[],"try":[["click","Store"],["visible","Saved 1"]]}',
    '{"try":[["click","Store"],["visible","Saved 1"]],"extra":true}',
    'Here you go: {"try":[]}', ' '.repeat(16385)+'{}'
  ]) assert.equal(journey(raw,request),null)
  for (const bad of [[],[store],[saved],[saved,store],[[1],saved],[null,store,saved],
    [store,['visible',' ']], [['click','Store',true],saved],[['fill','Note'],saved],
    [['fill','Note',{}],saved],[['open','Store'],saved],[['check','Store'],store,saved],
    [store,saved,['invalid','Clear']], [store,['visible','Saved 1',null]]
  ]) assert.equal(run(bad),null,JSON.stringify(bad))
})

test('caps the complete prefix at 24 steps and enforces value and label budgets',()=>{
  const pair=[store,saved]
  assert.equal(run(Array(15).fill(pair).flat()).length,24)
  assert.equal(run([['visible','Empty'],...Array(15).fill(pair).flat()]).length,23)
  assert.equal(run([...Array(23).fill(saved),store,saved]),null)
  for (const n of [96,97]) {
    const word='A'.repeat(n)
    assert.equal(Boolean(run([['click',word],saved],request+' Add "'+word+'".')),n===96)
  }
  for (const n of [0,140,141]) {
    const value=' '.repeat(n)
    assert.equal(Boolean(run([['fill','Note',value],['disabled','Store']])),n<=140)
  }
})

test('rejects invented labels, options, status messages and invented control names from fills',()=>{
  for (const steps of [
    [['click','Store it'],saved],[['choose','Tag','Outside'],saved],
    [['click','Saved 1'],saved],[['click','local page'],saved],[store,['visible','Saved successfully']],
    [store,['visible','Total 1']],[store,['disabled','Cancel']],
    [['fill','Note','Demo'],['click','Demo'],saved]
  ]) assert.equal(run(steps),null)
  assert.equal(run([store,saved],'Make a page with some buttons.'),null)
})

test('no disabled or missing target, conflicting state, or contradictory presence assertions',()=>{
  for (const steps of [
    [['disabled','Store'],store,saved],
    [['disabled','Store'],['visible','Store'],store,saved],
    [['absent','Store'],['enabled','Store'],store,saved],
    [['absent','Store'],['fill','Note','Test'],store,saved],
    [['enabled','Store'],['disabled','Store'],store,saved],
    [store,saved,['absent','saved 1']],
    [store,['absent','Empty'],['visible','EMPTY']]
  ]) assert.equal(run(steps),null,JSON.stringify(steps))
  assert.ok(run([['absent','Store'],['fill','Note','Test'],['enabled','Store'],store,saved]))
  assert.ok(run([['disabled','Store'],['fill','Note','Test'],store,saved]))
})

test('uses fictitious names consistently without exposing original names or losing case variants',()=>{
  const prompt='Use a "Visitor name" field and "Add" button. List each visitor with a button labeled "Remove" followed by their name.'
  const steps=run([
    ['fill','Visitor name','  Maya  '],['click','Add'],['visible','Maya'],
    ['fill','Visitor name','maya'],['disabled','Add'],['click','Remove Maya'],['absent','Maya']
  ],prompt)
  assert.ok(steps)
  assert.doesNotMatch(JSON.stringify(steps),/maya/i)
  const alias=steps[2].text
  assert.equal(steps[0].value,'  '+alias+'  ')
  assert.equal(steps[3].value,alias.toLowerCase())
  assert.equal(steps[5].name,'Remove '+alias)
  assert.equal(steps[6].text,alias)
})

test('limits data entry to fixtures and short searches of visible words',()=>{
  const catalog='Add "Search titles" for "Little boats" and a "Results 0" count.'
  assert.ok(run([['fill','Search titles','boat'],['visible','Results 1']],catalog))
  assert.equal(run([['fill','Search titles','car'],['visible','Results 0']],catalog),null)
  for (const value of ['a@example.test','43215678','123 Main St','https://example.test','Jane Doe','Secret','123-456-7890'])
    assert.equal(run([['fill','Note',value],saved]),null,value)
  for (const name of ['Password','Token','Email','Account PIN','API key','Card number','Phone','Username'])
    assert.equal(run([['fill',name,'Test'],saved],request+' Add "'+name+'".'),null,name)
  assert.equal(run([store,saved],request+' Require credentials.'),null)
})

test('rejects private destinations and grouped identifiers while keeping ordinary decimal amounts',()=>{
  for (const name of ['Account number','Telephone','Contact','Authentication code','Pass key','CVC','Employee ID',
    'employeeId','Customer_ID','Card.number','Ｔｅｌｅｐｈｏｎｅ','Postal code','IBAN','APIKey']) {
    assert.equal(run([['fill',name,'1234'],saved],request+' Add "'+name+'".'),null,name)
  }
  for (const value of ['011 222 333','011\n222\n333','12 34 56','Test 123 456'])
    assert.equal(run([['fill','Note',value],saved]),null,value)
  assert.ok(run([['fill','Price','12345.67'],saved],request+' Add "Price".'))
  assert.ok(run([['fill','Note','Test'],saved],request+' Show a card with an access code.'))
})

test('literal public controls and options may be unquoted, but predictions cannot be arbitrary prose',()=>{
  const prompt='Choose a Badge from Silver and Gold. Press Apply style to show “Style updated”.'
  const act=[['visible','Badge'],['choose','Badge','Gold'],['click','Apply style']]
  assert.deepEqual(run([...act,['visible','Style updated']],prompt),[
    {op:'choose',name:'Badge',value:'Gold'},{op:'click',name:'Apply style'},{op:'visible',text:'Style updated'}
  ])
  assert.equal(isQuotedLabel(prompt,'  style  UPDATED '),true)
  for (const raw of ['Gold','Apply style',null,'Badge']) assert.equal(isQuotedLabel(prompt,raw),false)
  for (const raw of ['Appl','Goldsmith','style','Random','Sil'])
    assert.equal(run([['click',raw],['visible','Style updated']],prompt),null)
  assert.equal(run([['click','Apply style'],['visible','Silver']],prompt),null)
  assert.equal(run([['click','Apply style'],['visible','Apply style']],prompt),null)
  assert.equal(run([['choose','Badge','Copper'],['visible','Style updated']],prompt),null)
})

test('stops before an ungrounded prediction without ignoring unsafe or contradictory later actions',()=>{
  const prompt='The Add button increases “Used 0/4”. Disable Add when full.'
  const start=[['click','Add'],['visible','Used 1/4']]
  for(const prediction of ['Used 5/4','Capacity reached']){
    const tail=[...start,['click','Add'],['visible',prediction]]
    assert.deepEqual(run(tail,prompt),run(start,prompt))
    for (const rest of [
      [['disabled','Add'],['click','Add']], [['absent','Add'],['enabled','Add']],
      [['fill','Add','555 444 333']], [['invalid','Add']]
    ]) assert.equal(run([...tail,...rest],prompt),null)
  }
})

test('accepts valid date and clock fixtures only where specified',()=>{
  const check=(field,value,description)=>run([['fill',field,value],['visible','Ready']],description+' Show "Ready".')
  const calendar='Provide a date input called Day.', clock='Use a time field called Bell.'
  assert.equal(check('Day','2024-02-29',calendar)[0].value,'2024-02-29')
  assert.equal(check('Bell','23:59',clock)[0].value,'23:59')
  for(const value of ['2025-02-29','2024-04-31','2024-13-01','2024-2-2'])
    assert.equal(check('Day',value,calendar),null)
  for(const value of ['24:00','12:60','1:00','2024-01-01'])
    assert.equal(check('Bell',value,clock),null)
  assert.equal(check('Day','01:00',calendar),null)
  assert.equal(check('Customer ID','2024-01-01',calendar+' Include Customer ID.'),null)
})

test('a character-count fixture keeps length and spaces without storing the proposed word',()=>{
  const steps=run([['fill','Message','  hello  '],['visible','Remaining 5']],
    'Use a Message field with ten characters maximum. Show “Remaining 10”.')
  assert.deepEqual(steps,[{op:'fill',name:'Message',value:'  xxxxx  '},{op:'visible',text:'Remaining 5'}])
})
