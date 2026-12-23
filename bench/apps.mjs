// Only prompt goes to the coding agent. Start each task on a fresh page and
// run its steps in order without reloading. A pass requires every action and
// assertion to succeed. The first failed step is enough to diagnose a failure.
//
// Names refer to visible, enabled controls (except when inspecting disabled
// state). A fill replaces the value, a choice uses the displayed option text,
// and a check toggles the checkbox once. Text assertions use visible page
// text. Normalize case and whitespace when matching, never when entering data.
const click = name => ({op:'click',name})
const fill = (name,value) => ({op:'fill',name,value})
const choose = (name,value) => ({op:'choose',name,value})
const check = name => ({op:'check',name})
const visible = text => ({op:'visible',text})
const absent = text => ({op:'absent',text})
const enabled = name => ({op:'enabled',name})
const disabled = name => ({op:'disabled',name})

const page = ' Build one local page with plain HTML, CSS and JavaScript. Use native buttons and form controls with the specified labels. Show status text on the page.'

export const apps = [
  {
    task:'Workshop guest list',
    prompt:'Make a welcoming signup desk for my two-seat pottery workshop. Start with an empty list and show "0 of 2 booked". Keep that count up to date. Give me a text field labeled "Guest name" and a "Book seat" button. Trim names and disable booking for blank or duplicate names (ignore case), or when both seats are taken. Keep the field editable even when full. On booking, list the trimmed name and clear the field. Each guest gets a button labeled "Cancel" followed by their name. Canceling removes only that guest and frees their seat.'+page,
    steps:[
      visible('0 of 2 booked'), disabled('Book seat'),
      fill('Guest name','   '), disabled('Book seat'),
      fill('Guest name','  Mina  '), enabled('Book seat'), click('Book seat'),
      visible('1 of 2 booked'), visible('Mina'), enabled('Cancel Mina'),
      fill('Guest name',' mINa '), disabled('Book seat'),
      fill('Guest name','Theo'), click('Book seat'),
      visible('2 of 2 booked'), enabled('Cancel Theo'),
      fill('Guest name','Quinn'), disabled('Book seat'),
      click('Cancel Mina'), absent('Mina'), visible('Theo'), visible('1 of 2 booked'),
      fill('Guest name','Rae'), enabled('Book seat'), click('Book seat'),
      visible('2 of 2 booked'), visible('Theo'), enabled('Cancel Rae'),
      click('Cancel Theo'), click('Cancel Rae'), visible('0 of 2 booked')
    ]
  },
  {
    task:'Print studio estimate',
    prompt:'Build a compact live quote card for our print studio. Use a number input labeled "Copies" starting at 1, a select labeled "Finish" with "Matte" (default, $2.50 per copy) and "Satin" ($3.25 per copy), and an unchecked "Rush" checkbox. Rush adds a flat $4 per order. The total should update immediately after any change and always show two decimals, starting at "Total $2.50". A "Reset quote" button should restore all three inputs and the initial total.'+page,
    steps:[
      visible('Total $2.50'),
      fill('Copies','3'), visible('Total $7.50'), absent('Total $2.50'),
      choose('Finish','Satin'), visible('Total $9.75'),
      check('Rush'), visible('Total $13.75'), absent('Total $9.75'),
      fill('Copies','5'), visible('Total $20.25'),
      choose('Finish','Matte'), visible('Total $16.50'),
      check('Rush'), visible('Total $12.50'),
      choose('Finish','Satin'), check('Rush'), visible('Total $20.25'),
      click('Reset quote'), visible('Total $2.50'), absent('Total $20.25'),
      fill('Copies','2'), visible('Total $5.00')
    ]
  },
  {
    task:'Astronomy study deck',
    prompt:'Create a night-themed flashcard app for astronomy club. Show one question at a time in this order. "Red planet" answers "Mars", "Largest planet" answers "Jupiter", and "Ringed planet" answers "Saturn". Hide answers until I click "Reveal". Disable "Again" and "Got it" until the answer is revealed. "Again" sends the card to the back of the queue. "Got it" removes it. Hide the answer on every new card. Once the queue is empty, replace the card with "Deck complete". Keep a "Start over" button available to restore the original deck.'+page,
    steps:[
      visible('Red planet'), absent('Mars'), absent('Largest planet'),
      disabled('Again'), disabled('Got it'), click('Reveal'),
      visible('Mars'), enabled('Again'), enabled('Got it'),
      click('Again'), visible('Largest planet'), absent('Mars'), absent('Jupiter'),
      disabled('Got it'), click('Reveal'), visible('Jupiter'), click('Got it'),
      visible('Ringed planet'), absent('Saturn'), click('Reveal'), visible('Saturn'),
      click('Got it'), visible('Red planet'), absent('Mars'), disabled('Again'),
      click('Reveal'), click('Got it'), visible('Deck complete'), absent('Red planet'),
      click('Start over'), visible('Red planet'), absent('Deck complete'), absent('Mars'),
      disabled('Got it'), click('Reveal'), click('Got it'), visible('Largest planet')
    ]
  },
  {
    task:'Dinner finder',
    prompt:'Build a dinner finder with four recipe cards. "Bean tacos" takes 15 minutes and is vegetarian, "Chicken tacos" takes 15, "Lentil soup" takes 25 and is vegetarian, and "Salmon salad" takes 20. Start with all cards visible. Combine a "Search recipes" text field (trim spaces, ignore case, match part of a title), a "Diet" select with "All" and "Vegetarian", and an "Under 20 minutes" checkbox. Apply all active filters together on each change. Show "No matching recipes" only when nothing matches. Include "Clear filters" to reset everything.'+page,
    steps:[
      visible('Bean tacos'), visible('Chicken tacos'), visible('Lentil soup'),
      visible('Salmon salad'), absent('No matching recipes'),
      check('Under 20 minutes'), visible('Chicken tacos'), visible('Bean tacos'),
      absent('Salmon salad'), absent('Lentil soup'),
      choose('Diet','Vegetarian'), visible('Bean tacos'), absent('Chicken tacos'),
      fill('Search recipes','  SOu  '), visible('No matching recipes'), absent('Bean tacos'),
      check('Under 20 minutes'), visible('Lentil soup'), absent('No matching recipes'),
      fill('Search recipes','taco'), visible('Bean tacos'), absent('Chicken tacos'),
      absent('Lentil soup'), choose('Diet','All'), visible('Chicken tacos'),
      choose('Diet','Vegetarian'), check('Under 20 minutes'),
      click('Clear filters'), visible('Bean tacos'), visible('Chicken tacos'),
      visible('Lentil soup'), visible('Salmon salad'), absent('No matching recipes')
    ]
  },
  {
    task:'Trivia scorekeeper',
    prompt:'Make a bold scoreboard for trivia night. Show the teams and their scores as "Gold 0" and "Blue 0" at the start. Give them "Gold +1" and "Blue +1" buttons. At three points announce "Gold wins" or "Blue wins" and disable both scoring buttons. "Undo" must reverse the most recent point across both teams, one click at a time, including a winning point. Remove the winner announcement and resume scoring after undoing a win. Disable Undo when there is no history. "Reset game" starts a fresh game and clears history.'+page,
    steps:[
      visible('Gold 0'), visible('Blue 0'), disabled('Undo'),
      click('Gold +1'), click('Blue +1'), click('Gold +1'),
      visible('Gold 2'), visible('Blue 1'), absent('Gold wins'),
      click('Gold +1'), visible('Gold 3'), visible('Gold wins'),
      disabled('Gold +1'), disabled('Blue +1'), enabled('Undo'),
      click('Undo'), visible('Gold 2'), absent('Gold wins'),
      enabled('Gold +1'), enabled('Blue +1'),
      click('Undo'), visible('Gold 1'), visible('Blue 1'),
      click('Undo'), visible('Blue 0'), visible('Gold 1'),
      click('Blue +1'), click('Blue +1'), click('Blue +1'),
      visible('Blue wins'), visible('Gold 1'), disabled('Gold +1'),
      click('Reset game'), visible('Gold 0'), visible('Blue 0'),
      absent('Blue wins'), disabled('Undo'), enabled('Gold +1'), enabled('Blue +1')
    ]
  }
]
