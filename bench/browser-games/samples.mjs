import {basicDesign} from '../../server/games/spec.js'

import * as race from '../../server/games/runtime/race.js'
import * as quest from '../../server/games/runtime/quest.js'
import * as platform from '../../server/games/runtime/platform.js'
import * as arena from '../../server/games/runtime/arena.js'
export const modes={race,quest,platform,arena}
export const samples=[
  'Make a 3D neon racing game with 4 bots, 6 checkpoints and a cyan car called "Pulse Circuit".',
  'Make a 3D treasure hunt game called "Acorn Run" where an orange fox collects 8 acorns in a forest.',
  'Create a 3D platformer game with floating islands, double jump, a fox and 7 stars called "Tidebound".',
  'Build a 3D lunar arena shooter game called "Orbit Patrol" with 4 enemy drones, a cyan robot and target 10.'
].map(prompt=>({prompt,spec:basicDesign(prompt)}))
