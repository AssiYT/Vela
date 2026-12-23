// Same format as bench/apps.mjs. Only prompt is public to the coding agent.
const click=name=>({op:'click',name})
const check=name=>({op:'check',name})
const fill=(name,value)=>({op:'fill',name,value})
const choose=(name,value)=>({op:'choose',name,value})
const shown=text=>({op:'visible',text})
const gone=text=>({op:'absent',text})
const on=name=>({op:'enabled',name})
const off=name=>({op:'disabled',name})
const page=' Make a single local page with plain HTML, CSS and JavaScript. Use native controls with the exact labels given and show status text directly on the page.'

export const apps=[
  {
    task:'Release preflight',
    prompt:'Make a release checklist for a tiny design team. Start with unchecked boxes "Art ready", "Copy ready" and "Needs translation". Only the first two count toward "0 of 2 ready". When Needs translation is on, show an extra required "Translation ready" checkbox and count out of three. Turning the option off hides and clears that extra checkbox. Enable "Publish" only when every required item is checked. Publishing shows "Release live", locks all checkboxes and disables Publish. Enable "Reopen" only while live. Reopening removes that message and restores editing without losing checks.'+page,
    steps:[
      shown('0 of 2 ready'), gone('Translation ready'), off('Publish'), off('Reopen'),
      check('Art ready'), shown('1 of 2 ready'), off('Publish'),
      check('Copy ready'), shown('2 of 2 ready'), on('Publish'),
      check('Needs translation'), shown('2 of 3 ready'), shown('Translation ready'), off('Publish'),
      check('Translation ready'), shown('3 of 3 ready'), on('Publish'),
      check('Needs translation'), shown('2 of 2 ready'), gone('Translation ready'), on('Publish'),
      check('Needs translation'), shown('2 of 3 ready'), off('Publish'),
      check('Translation ready'), click('Publish'), shown('Release live'), off('Publish'),
      off('Art ready'), off('Copy ready'), off('Needs translation'), off('Translation ready'), on('Reopen'),
      click('Reopen'), gone('Release live'), shown('3 of 3 ready'), off('Reopen'), on('Publish'),
      check('Copy ready'), shown('2 of 3 ready'), off('Publish'), check('Needs translation'),
      shown('1 of 2 ready'), gone('Translation ready'), check('Copy ready'), click('Publish'), shown('Release live')
    ]
  },
  {
    task:'Location notebook',
    prompt:'I’m scouting film locations. Give me a "Location" dropdown with "Harbor" first and "Forest" second, a "Field note" textarea and a separate read-only preview of the saved text. Each location starts blank and keeps its own draft and saved note as I switch back and forth. Show "Nothing saved" in an empty preview. Show "Unsaved edits" when the draft differs from the saved note, otherwise "Up to date". Enable "Save note" and "Discard edits" only while changed. Saving accepts even an empty draft. Discarding restores the saved version. In-memory storage is enough.'+page,
    steps:[
      shown('Nothing saved'), shown('Up to date'), off('Save note'), off('Discard edits'),
      fill('Field note','Crane platform'), shown('Unsaved edits'), shown('Nothing saved'),
      on('Save note'), on('Discard edits'), click('Save note'), shown('Crane platform'), gone('Nothing saved'), off('Save note'),
      fill('Field note','Blue rooftops'), shown('Crane platform'), shown('Unsaved edits'),
      choose('Location','Forest'), gone('Crane platform'), shown('Nothing saved'), off('Save note'),
      fill('Field note','Pine trail'), shown('Unsaved edits'),
      choose('Location','Harbor'), shown('Crane platform'), shown('Unsaved edits'), click('Discard edits'),
      shown('Up to date'), off('Discard edits'), shown('Crane platform'),
      choose('Location','Forest'), on('Save note'), click('Save note'), shown('Pine trail'), off('Save note'),
      choose('Location','Harbor'), gone('Pine trail'), shown('Crane platform'), off('Save note'),
      fill('Field note','Crane platform'), off('Discard edits'),
      fill('Field note',''), on('Save note'), click('Save note'), shown('Nothing saved'), gone('Crane platform'),
      choose('Location','Forest'), shown('Pine trail'), off('Discard edits')
    ]
  },
  {
    task:'Sound check',
    prompt:'Build a two-track mixer mockup, no audio required. Number inputs "Voice level" and "Beat level" run from 0 to 100 and start at 80 and 60. Add "Mute voice" and "Mute beat" checkboxes, initially clear. Show live effective levels as "Voice output 80" and "Beat output 60". "Solo voice" and "Solo beat" buttons silence the other track. Clicking a different solo switches tracks. Clicking the active solo again exits solo. Mute always wins, even on a solo track. Level edits during silence must be remembered. Show "Solo off", "Voice isolated" or "Beat isolated". "Reset mix" restores the initial mix.'+page,
    steps:[
      shown('Solo off'), shown('Voice output 80'), shown('Beat output 60'),
      click('Solo voice'), shown('Voice isolated'), shown('Beat output 0'), shown('Voice output 80'),
      fill('Beat level','35'), shown('Beat output 0'),
      check('Mute voice'), shown('Voice output 0'), shown('Beat output 0'),
      click('Solo beat'), shown('Beat isolated'), gone('Voice isolated'), shown('Beat output 35'), shown('Voice output 0'),
      check('Mute beat'), shown('Beat output 0'), click('Solo beat'), shown('Solo off'),
      shown('Voice output 0'), shown('Beat output 0'),
      fill('Voice level','41'), check('Mute voice'), shown('Voice output 41'), shown('Beat output 0'),
      check('Mute beat'), shown('Beat output 35'), click('Solo beat'), shown('Voice output 0'),
      fill('Beat level','0'), shown('Beat output 0'), check('Mute voice'), click('Reset mix'),
      shown('Solo off'), shown('Voice output 80'), shown('Beat output 60'),
      click('Solo voice'), click('Solo voice'), shown('Beat output 60'), shown('Voice output 80'), shown('Solo off')
    ]
  },
  {
    task:'Key and gate',
    prompt:'Make a tiny keyboard-free puzzle on a visible 3 by 3 grid. Columns A to C go left to right and rows 1 to 3 go top to bottom. Start at A1 with a wall at B2, a key at C1 and the exit at C3. Use "Up", "Down", "Left" and "Right" buttons. Disable moves outside the grid, into the wall or into the exit without the key. Pick up the key automatically. Show "At A1", "Moves 0" and "No key", updating those labels including "Key held". Reaching C3 shows "Escaped" and locks movement. "Restart" resets everything.'+page,
    steps:[
      shown('At A1'), shown('Moves 0'), shown('No key'), off('Up'), off('Left'), on('Down'), on('Right'),
      click('Down'), shown('At A2'), off('Right'), click('Down'), click('Right'),
      shown('At B3'), shown('Moves 3'), off('Right'), off('Up'), off('Down'), gone('Escaped'),
      click('Left'), click('Up'), click('Up'), click('Right'), shown('At B1'), off('Down'),
      click('Right'), shown('At C1'), shown('Moves 8'), shown('Key held'), gone('No key'),
      click('Down'), shown('At C2'), off('Left'), on('Down'),
      click('Down'), shown('At C3'), shown('Moves 10'), shown('Escaped'),
      off('Up'), off('Down'), off('Left'), off('Right'), click('Restart'),
      gone('Escaped'), shown('At A1'), shown('Moves 0'), shown('No key'), gone('Key held'), on('Down'),
      click('Right'), click('Right'), shown('Key held'), shown('Moves 2')
    ]
  },
  {
    task:'Paste cleanup',
    prompt:'I paste messy lists of names into a mailing tool. Make a "Names" textarea and a live, separate preview. Trim each line and drop empty lines. Add checkboxes "Remove duplicates" (initially checked) and "Sort names" (initially unchecked). For duplicates, compare without regard to case and keep the first spelling. Sort alphabetically ignoring case, keeping ties in input order. Changing options must never edit the source. Join the results with " / " and show "Names 3" for three entries, updating the count live. When empty show "Names 0" and "No names yet". "Clear names" empties the textarea without changing options.'+page,
    steps:[
      shown('Names 0'), shown('No names yet'),
      fill('Names','  Mo  \nAda\n \nMO\n  Bea\nada '), shown('Names 3'), shown('Mo / Ada / Bea'), gone('No names yet'),
      check('Sort names'), shown('Ada / Bea / Mo'), shown('Names 3'),
      check('Remove duplicates'), shown('Names 5'), shown('Ada / ada / Bea / Mo / MO'),
      check('Sort names'), shown('Mo / Ada / MO / Bea / ada'), shown('Names 5'),
      check('Remove duplicates'), shown('Mo / Ada / Bea'), shown('Names 3'),
      fill('Names','\n \n'), shown('Names 0'), shown('No names yet'), gone('Mo / Ada / Bea'),
      check('Remove duplicates'), check('Sort names'),
      fill('Names','zara\nryan\nRyan'), shown('ryan / Ryan / zara'), shown('Names 3'),
      click('Clear names'), shown('No names yet'), shown('Names 0'), gone('ryan / Ryan / zara'),
      fill('Names','Bea\nAnn\nann'), shown('Ann / ann / Bea'), shown('Names 3'),
      check('Remove duplicates'), shown('Ann / Bea'), shown('Names 2')
    ]
  }
]
