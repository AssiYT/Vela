const click=name=>({op:'click',name}),check=name=>({op:'check',name})
const fill=(name,value)=>({op:'fill',name,value}),choose=(name,value)=>({op:'choose',name,value})
const off=name=>({op:'disabled',name}),on=name=>({op:'enabled',name})
const yes=text=>({op:'visible',text}),no=text=>({op:'absent',text})

const cases=[
  [
    "I host open mic nights. Make a tiny stage manager starting with Nova, Rue and Kit in that order. Show “On stage: Nova” and “Waiting: Rue, Kit” and update both lines as we go. Rotate puts the singer at the back. Done takes them out. Show “Waiting: none” for an empty queue and “Stage clear” instead of a singer at the end. Disable Rotate with fewer than two people and Done with nobody. Give me Undo for either action, as many steps back as I want, disabled at the start. Use buttons with those exact names.",
    [
      yes('On stage: Nova'),yes('Waiting: Rue, Kit'),off('Undo'),click('Rotate'),yes('On stage: Rue'),
      yes('Waiting: Kit, Nova'),click('Done'),yes('On stage: Kit'),yes('Waiting: Nova'),click('Rotate'),
      yes('On stage: Nova'),click('Done'),yes('On stage: Kit'),off('Rotate'),yes('Waiting: none'),click('Done'),
      yes('Stage clear'),no('On stage: Kit'),off('Done'),off('Rotate'),click('Undo'),yes('On stage: Kit'),
      no('Stage clear'),on('Done'),off('Rotate'),click('Undo'),yes('On stage: Nova'),yes('Waiting: Kit'),
      on('Rotate'),click('Undo'),click('Done'),yes('On stage: Nova'),yes('Waiting: none'),click('Undo'),
      click('Undo'),yes('On stage: Rue'),yes('Waiting: Kit, Nova'),click('Undo'),off('Undo'),yes('On stage: Nova')
    ]
  ],
  [
    "Make me a no-fuss page for planning a late-night recording. Label a native time input Start, and two number fields Takes and Minutes per take. Start blank. Show the finish time live in 24-hour HH:MM and add “next day” only when crossing midnight. Leave five minutes between takes, never after the last one. A native checkbox called Skip breaks removes those gaps. While anything's missing, either number isn't a positive integer or the whole session takes 24 hours or more, hide the result and say “Check session”.",
    [
      yes('Check session'),fill('Start','23:35'),fill('Takes','2'),yes('Check session'),fill('Minutes per take','10'),
      yes('00:00'),yes('next day'),no('Check session'),check('Skip breaks'),yes('23:55'),no('00:00'),no('next day'),
      fill('Takes','1'),check('Skip breaks'),yes('23:45'),fill('Takes','3'),yes('00:15'),yes('next day'),
      fill('Takes','1.5'),yes('Check session'),no('00:15'),fill('Takes','1'),fill('Minutes per take','1440'),
      yes('Check session'),no('next day'),fill('Start','09:07'),fill('Minutes per take','61'),yes('10:08'),
      fill('Minutes per take','0'),yes('Check session'),no('10:08')
    ]
  ],
  [
    "A family pottery class needs a photo consent form. Use clearly labelled fields Student and, only for a Minor, Guardian. Minor and I agree are native checkboxes, initially clear. Enable the Sign button only after consent and all required names contain more than whitespace. If someone unchecks Minor, discard the guardian's name. Signing switches to a receipt showing the trimmed names that apply and a Revoke button. Revoke should return a blank unsigned form and remove the receipt. Keep it friendly.",
    [
      off('Sign'),check('I agree'),off('Sign'),fill('Student','  Mina  '),on('Sign'),check('Minor'),off('Sign'),
      fill('Guardian','   '),off('Sign'),fill('Guardian','Tomas'),on('Sign'),check('Minor'),on('Sign'),
      check('Minor'),off('Sign'),fill('Guardian','Iris'),check('I agree'),off('Sign'),check('I agree'),
      click('Sign'),yes('Mina'),yes('Iris'),no('Tomas'),click('Revoke'),no('Mina'),no('Iris'),off('Sign'),
      fill('Student','Lin'),off('Sign'),check('I agree'),click('Sign'),yes('Lin'),no('Iris'),click('Revoke'),
      check('I agree'),off('Sign')
    ]
  ],
  [
    "I need a tiny cabin stay planner. Arrival and Departure are native date inputs, blank to start. Show a live line like “Nights: 3” for valid stays, counting calendar nights (no time zones), with up to 7 nights allowed. For missing dates show “Pick both dates”, for same or reversed dates “Leave later”, and for longer stays “One week max”. Show only the current result. The button One more night advances departure a day, enabled only for valid stays shorter than seven nights.",
    [
      yes('Pick both dates'),off('One more night'),fill('Arrival','2028-02-28'),fill('Departure','2028-03-01'),
      yes('Nights: 2'),no('Pick both dates'),click('One more night'),yes('Nights: 3'),fill('Arrival','2028-03-02'),
      yes('Leave later'),no('Nights: 3'),off('One more night'),fill('Arrival','2028-03-03'),yes('Leave later'),
      fill('Departure','2028-03-11'),yes('One week max'),no('Leave later'),off('One more night'),
      fill('Departure','2028-03-09'),yes('Nights: 6'),no('One week max'),click('One more night'),yes('Nights: 7'),
      off('One more night'),fill('Arrival',''),yes('Pick both dates'),no('Nights: 7'),
      fill('Arrival','2029-12-30'),fill('Departure','2030-01-01'),yes('Nights: 2'),on('One more night')
    ]
  ],
  [
    "Build a little refill station simulator for our fair. Start with “Tank: 9 L”, “Cups: 0” and “Waste: 0 L”. Pick a cup size from a native Size dropdown (1 L by default, 2 L or 3 L). A Pour button fills one cup, disabled if there's too little left. The Refill button dumps any remaining water into the cumulative waste total and tops the tank up to 9 L without resetting cups or size. Disable it when full. Update those three readouts immediately. I want to demonstrate waste to visitors.",
    [
      yes('Tank: 9 L'),yes('Cups: 0'),yes('Waste: 0 L'),off('Refill'),click('Pour'),yes('Tank: 8 L'),
      choose('Size','3 L'),click('Pour'),click('Pour'),yes('Tank: 2 L'),yes('Cups: 3'),off('Pour'),click('Refill'),
      yes('Waste: 2 L'),yes('Tank: 9 L'),off('Refill'),click('Pour'),yes('Tank: 6 L'),yes('Cups: 4'),
      click('Refill'),yes('Waste: 8 L'),choose('Size','2 L'),click('Pour'),yes('Tank: 7 L'),click('Pour'),
      click('Pour'),click('Pour'),yes('Tank: 1 L'),off('Pour'),choose('Size','1 L'),click('Pour'),yes('Tank: 0 L'),
      yes('Cups: 9'),off('Pour'),click('Refill'),yes('Waste: 8 L'),on('Pour')
    ]
  ],
  [
    "Can you make a simple before/after comparison for our trail survey? Two native selects Before and After both offer Pine (12 birds), Reed (8 birds), and Moss (12 birds), using just the site names as options. Start Pine to Reed. Show a single live summary like “Pine → Reed: -4 birds”, using after minus before, a plus for gains and plain 0 for ties. For the same site show just “Choose different sites” instead and disable the Swap button. Swap should exchange both picks.",
    [
      yes('Pine → Reed: -4 birds'),click('Swap'),yes('Reed → Pine: +4 birds'),no('Pine → Reed: -4 birds'),
      choose('Before','Moss'),yes('Moss → Pine: 0 birds'),on('Swap'),choose('After','Moss'),yes('Choose different sites'),
      no('Moss → Pine: 0 birds'),off('Swap'),choose('Before','Reed'),no('Choose different sites'),
      yes('Reed → Moss: +4 birds'),click('Swap'),yes('Moss → Reed: -4 birds'),choose('Before','Reed'),
      off('Swap'),yes('Choose different sites'),choose('After','Pine'),click('Swap'),yes('Pine → Reed: -4 birds')
    ]
  ],
  [
    "Make a one-screen doubles rotation board for four players. Round 1 is Ana + Bo versus Cal + Di. In round 2 Ana partners Cal, then Di in round 3. Show both pairings as “Ana + Bo” and “Cal + Di” etc., names in alphabetical order within each pair, plus the round number as “Round 1” etc. Only the current round should show. Next and Previous buttons wrap around these three rounds. Let us swap who's playing as Bo by changing a labelled text field Substitute and pressing Replace. That name takes Bo's spot in every round, in the same display position, without jumping rounds.",
    [
      yes('Round 1'),yes('Ana + Bo'),yes('Cal + Di'),click('Previous'),yes('Round 3'),yes('Ana + Di'),
      yes('Bo + Cal'),no('Cal + Di'),click('Next'),yes('Round 1'),click('Next'),yes('Round 2'),yes('Ana + Cal'),
      yes('Bo + Di'),fill('Substitute','Ben'),click('Replace'),yes('Round 2'),yes('Ben + Di'),no('Bo + Di'),
      click('Next'),yes('Ben + Cal'),yes('Ana + Di'),click('Next'),yes('Ana + Ben'),no('Ana + Bo'),
      fill('Substitute','Bea'),click('Replace'),yes('Ana + Bea'),no('Ana + Ben'),click('Previous'),yes('Bea + Cal')
    ]
  ],
  [
    "Build a caption composer for the little screen outside my cafe. One multiline field labelled Caption, and a native checkbox Add tag that appends a space and #cafe to the preview only. Trim the caption's outer whitespace first. Show the preview live and count down from 20 characters, e.g. “Left: 20”, including spaces, line breaks and any tag. At over 20 keep counting into negatives. Disable the Send button for empty or overlong captions. Sending should show a separate line “Sent: …” with the final text, unchanged by further edits until the next send. Start empty with the tag off.",
    [
      off('Send'),yes('Left: 20'),fill('Caption','  Fresh pie  '),yes('Fresh pie'),yes('Left: 11'),check('Add tag'),
      yes('Fresh pie #cafe'),yes('Left: 5'),click('Send'),yes('Sent: Fresh pie #cafe'),fill('Caption','123456789012345'),
      yes('Left: -1'),off('Send'),yes('Sent: Fresh pie #cafe'),fill('Caption','12345678901234'),yes('Left: 0'),
      on('Send'),check('Add tag'),yes('Left: 6'),fill('Caption','Hot\nsoup'),yes('Left: 12'),click('Send'),
      yes('Sent: Hot soup'),no('Sent: Fresh pie #cafe'),fill('Caption','   '),off('Send'),check('Add tag'),
      off('Send'),yes('Sent: Hot soup')
    ]
  ],
  [
    "I want a photo shortlisting page. Start in review mode showing only Dune, the first of Dune, Harbor, Iris and Vale in order. Keep or Pass buttons advance one photo. After the last show “Review complete” and list only the kept names, or “No picks” if empty. A Review passes button on that summary lets me go through only the passed photos again, in order, preserving earlier picks. Disable it when there are no passes. No actual photos needed, just the names.",
    [
      yes('Dune'),no('Harbor'),click('Pass'),yes('Harbor'),no('Dune'),click('Pass'),yes('Iris'),click('Pass'),
      yes('Vale'),click('Pass'),yes('Review complete'),yes('No picks'),no('Vale'),click('Review passes'),
      no('Review complete'),yes('Dune'),click('Keep'),yes('Harbor'),click('Pass'),yes('Iris'),click('Keep'),
      yes('Vale'),click('Pass'),yes('Dune'),yes('Iris'),no('Harbor'),no('Vale'),no('No picks'),click('Review passes'),
      yes('Harbor'),no('Iris'),click('Keep'),yes('Vale'),click('Keep'),yes('Review complete'),yes('Dune'),
      yes('Harbor'),yes('Iris'),yes('Vale'),off('Review passes')
    ]
  ],
  [
    "I'd love a simple flight packing helper. Two bags called Cabin and Hold, limited to 7 and 20 kg. Show their current loads like “Cabin: 0/7 kg” and “Hold: 0/20 kg”. Choose a Destination with a native dropdown (Cabin by default or Hold) and enter a whole positive number of kg in Weight. The Pack button adds it to that bag, disabled for invalid weights or if it won't fit. Unpack removes the most recently packed item from the selected bag, disabled when that bag is empty. Keep each bag's history separate.",
    [
      yes('Cabin: 0/7 kg'),yes('Hold: 0/20 kg'),off('Unpack'),fill('Weight','4'),click('Pack'),yes('Cabin: 4/7 kg'),
      fill('Weight','4'),off('Pack'),choose('Destination','Hold'),off('Unpack'),fill('Weight','17'),click('Pack'),
      yes('Hold: 17/20 kg'),fill('Weight','3'),click('Pack'),yes('Hold: 20/20 kg'),fill('Weight','1'),off('Pack'),
      choose('Destination','Cabin'),fill('Weight','3'),click('Pack'),yes('Cabin: 7/7 kg'),click('Unpack'),
      yes('Cabin: 4/7 kg'),yes('Hold: 20/20 kg'),click('Unpack'),off('Unpack'),yes('Cabin: 0/7 kg'),
      choose('Destination','Hold'),click('Unpack'),yes('Hold: 17/20 kg'),on('Unpack'),fill('Weight','1.5'),
      off('Pack'),fill('Weight','0'),off('Pack'),fill('Weight','3'),on('Pack')
    ]
  ]
]

export const apps=cases.map(([prompt,steps],i)=>({task:'App7-'+String(i+1).padStart(2,'0'),prompt,steps}))
