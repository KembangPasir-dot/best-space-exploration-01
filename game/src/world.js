// Far Signal — the star cluster. One job: build the whole galaxy from a
// seed. Seven systems, each with its own star, planets, hazards and
// story. The same seed always builds the same cluster, so a seed a
// player types in can be shared and replayed.

import { mulberry32, range, pick, shuffle } from './rng.js';

export const PLANET_TYPES = ['rocky', 'gas', 'ice', 'lava', 'ocean', 'ringed'];

const STAR_COLORS = {
  yellow: ['#ffd76a', '#ffedb0', '#f5a623'],
  orange: ['#ff9a3c', '#ffc27a', '#e06a00'],
  blue: ['#7ab8ff', '#bcd9ff', '#2f6fd0'],
  red: ['#ff6a5e', '#ffb0a6', '#c22e1f'],
  white: ['#f2f5ff', '#ffffff', '#aebfe0'],
  purple: ['#b78cff', '#dcc6ff', '#6a3fd0'],
  teal: ['#5fe8cf', '#a9fff0', '#0f8a76'],
};

const SYSTEM_THEMES = [
  { name: 'Helios Gate', star: 'yellow', blurb: 'Home beacon. The last warm light before the dark.' },
  { name: 'Ember Drift', star: 'orange', blurb: 'A dying ember star. Asteroids drift where planets burned.' },
  { name: 'Tidepool', star: 'blue', blurb: 'Blue star, blue worlds. Something here once had oceans.' },
  { name: 'Ashen Choir', star: 'red', blurb: 'A red giant hums. Radiation sings off the lava worlds.' },
  { name: 'The Pale Ring', star: 'white', blurb: 'Cold white star. Ringed giants turn in slow silence.' },
  { name: 'Hollow Star', star: 'purple', blurb: 'A star that bent wrong. Its black hole keeps the dark.' },
  { name: 'Veil Relay', star: 'teal', blurb: 'The signal lives here. Something is still transmitting.' },
];

const NAME_STARTS = ['Ke', 'Va', 'Os', 'Mir', 'Tho', 'Ze', 'Al', 'Ny', 'Ru', 'Sa', 'Il', 'Tor'];
const NAME_MIDS = ['th', 'ra', 'lon', 'vi', 'ka', 'sen', 'dor', 'bel', 'qui', 'mar'];
const NAME_ENDS = ['a', 'e', 'is', 'on', 'ar', 'eth', 'ia', 'um', 'or', 'yne'];

const TYPE_DISCOVERY = {
  rocky: [
    'Cracked basalt plains under a thin sky. Old impact scars, no footprints.',
    'A world of stone and dust. Seismic readings show hollow chambers below.',
    'Iron-rich ridges catch the starlight. The ground hums, faintly, when scanned.',
  ],
  gas: [
    'Storm bands wider than continents. Lightning walks the cloud decks.',
    'A giant of hydrogen and helium. Something metallic glints deep in the murk.',
    'Winds at nine hundred kilometres an hour. The clouds hide a perfect circle.',
  ],
  ice: [
    'Frozen methane seas under a pale sun. Cracks glow blue from below.',
    'A white world, silent. Under the ice, liquid water moves in the dark.',
    'Glaciers ground to glass. A signal echo bounces off the ice shelf.',
  ],
  lava: [
    'Rivers of molten rock braid the dark side. The crust is never still.',
    'Volcanoes breathe ash into a sulphur sky. Heat shimmers off every ridge.',
    'A world still being born. Lava fountains light the night like slow fireworks.',
  ],
  ocean: [
    'One ocean, no land. Waves roll unbroken around the whole world.',
    'Shallow seas over black sand. Something large moves beneath the swell.',
    'Water the colour of deep glass. Tides pull at the probe like a hand.',
  ],
  ringed: [
    'Rings of ice and stone, bright as a cut gem. Shepherd moons keep the lanes.',
    'A giant wearing a halo of rubble. The rings sing on the radio band.',
    'Dust and ice in perfect orbit. A derelict fragment tumbles in the outer ring.',
  ],
};

const CLUES = [
  'A faint carrier wave rides the static. It points further out, toward the dark.',
  'The scan catches the signal’s echo, stronger than here. The source is further along.',
  'Old telemetry, half-corrupted: “...relay still... ...keep listening...”',
  'The signal’s rhythm matches a pulse recorded here years ago. It is getting closer.',
];

function planetName(rng) {
  return pick(rng, NAME_STARTS) + pick(rng, NAME_MIDS) + pick(rng, NAME_ENDS);
}

// Build one planet. `orbitIndex` spreads the orbits so nothing overlaps.
function makePlanet(rng, systemIndex, orbitIndex, isCache, isClue) {
  const type = pick(rng, PLANET_TYPES);
  const size = type === 'gas' || type === 'ringed' ? range(rng, 22, 30) : range(rng, 11, 19);
  const orbit = 120 + orbitIndex * range(rng, 62, 78);
  const planet = {
    id: `s${systemIndex}p${orbitIndex}`,
    name: planetName(rng),
    type,
    size,
    orbit,
    angle: rng() * Math.PI * 2,
    speed: range(rng, 0.02, 0.07) * (rng() < 0.5 ? 1 : -1),
    moons: [],
    isCache,
    isClue,
    scanned: false,
    discovery: pick(rng, TYPE_DISCOVERY[type]),
    clue: isClue ? pick(rng, CLUES) : null,
    reward: isCache ? { fuel: 30 } : { energy: 25 },
  };
  if (rng() < 0.45) {
    const moons = 1 + Math.floor(rng() * 2);
    for (let m = 0; m < moons; m++) {
      planet.moons.push({
        size: range(rng, 3, 6),
        orbit: size + 12 + m * 10,
        angle: rng() * Math.PI * 2,
        speed: range(rng, 0.15, 0.4),
      });
    }
  }
  return planet;
}

function makeSystem(rng, theme, index, isSource) {
  const planets = [];
  const count = 3 + Math.floor(rng() * 3);
  const cacheIndex = Math.floor(rng() * count);
  const clueIndex = (cacheIndex + 1 + Math.floor(rng() * (count - 1))) % count;
  for (let i = 0; i < count; i++) {
    planets.push(makePlanet(rng, index, i, i === cacheIndex, i === clueIndex));
  }
  const hazards = [];
  if (index === 1) hazards.push({ kind: 'asteroids', belt: 210, count: 26 });
  if (index === 3) hazards.push({ kind: 'radiation', x: 0, y: 0, radius: 150 });
  if (index === 5) hazards.push({ kind: 'blackhole', x: 0, y: 0, radius: 46 });
  if (index === 2) hazards.push({ kind: 'asteroids', belt: 260, count: 16 });
  if (index === 4) hazards.push({ kind: 'radiation', x: 150, y: -90, radius: 110 });
  return {
    id: `s${index}`,
    index,
    name: theme.name,
    blurb: theme.blurb,
    star: theme.star,
    starColors: STAR_COLORS[theme.star],
    starRadius: range(rng, 26, 34),
    planets,
    hazards,
    isSource,
    anomaly: isSource
      ? { name: 'The Veil Relay', x: 180, y: -120, radius: 18, scanned: false }
      : null,
  };
}

// The galaxy: positions on a 920x600 map, jump links, signal source.
export function buildGalaxy(seed) {
  const rng = mulberry32(seed);
  const systems = SYSTEM_THEMES.map((theme, i) => makeSystem(rng, theme, i, i === 6));
  const spots = shuffle(rng, [
    { x: 90, y: 300 }, { x: 240, y: 160 }, { x: 260, y: 430 },
    { x: 450, y: 300 }, { x: 560, y: 130 }, { x: 640, y: 450 },
    { x: 820, y: 290 },
  ]);
  // Keep the start at the left and the source at the right so the route
  // reads left to right: home, then ever further out.
  systems[0].x = 90; systems[0].y = 300;
  systems[6].x = 820; systems[6].y = 290;
  const middle = [1, 2, 3, 4, 5];
  const rest = shuffle(rng, spots.slice(1, 6));
  middle.forEach((sys, i) => {
    systems[sys].x = rest[i].x;
    systems[sys].y = rest[i].y;
  });
  // Jump links: a chain home -> source, plus two shortcuts.
  const links = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [0, 2], [3, 5]];
  return { seed, systems, links, sourceIndex: 6, startIndex: 0 };
}

export function jumpCost(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  return Math.max(6, Math.round(4 + dist / 34));
}

export function systemDistance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}
