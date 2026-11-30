// Every tuning number and colour of Tradewind Ledger in one place. The screen is a fixed 1280x720
// logical area (sea view on the left, crew/cargo panel on the right); the renderer scales it to
// the window. The charted sea is larger than the screen and the camera follows the player's ship.
// Units: distances in chart pixels, speeds in pixels per second, angles in radians (0 = east,
// clockwise on screen), times in seconds.

export const FIELD = { width: 1280, height: 720 };

/** The right-hand crew/cargo panel; the sea view is everything to its left (980 + 300 = 1280). */
export const PANEL = {
  width: 300,
  padding: 18,
  /** Top to bottom: heading, then these blocks (render.js decides their heights). */
  sections: ['wind', 'crew', 'hold', 'gold', 'hull', 'guns', 'objective'],
};
export const VIEW = { width: FIELD.width - PANEL.width, height: FIELD.height };

/** The camera keeps the player's ship centred in the sea view, looking a little ahead of its bow. */
export const CAMERA = { lookAhead: 60, follow: 6 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The whole charted sea, and the grid lines drawn over it. */
export const CHART = {
  width: 3600,
  height: 2400,
  gridSpacing: 200,
  /** Ships cannot sail closer than this to the chart's edge (they turn back, as at the edge of the map). */
  edgeMargin: 120,
  shoalSlow: 0.55,
  shoalDamagePerSecond: 2,
  /** Hull lost ramming land at full speed (scaled by the speed of the impact). */
  islandDamage: 18,
};

/** Chart positions are fixed (not seeded), so every run and every screenshot sails the same sea. x, y = centre; r = radius. */
export const PORTS = [
  { id: 'gull', name: 'Gull Haven', x: 500, y: 1800, r: 70, home: true },
  { id: 'salt', name: 'Saltmere', x: 1500, y: 450, r: 60 },
  { id: 'lantern', name: 'Lantern Quay', x: 1750, y: 1350, r: 55 },
  { id: 'ember', name: 'Cape Ember', x: 2400, y: 1950, r: 65 },
  { id: 'marrow', name: 'Port Marrow', x: 3100, y: 700, r: 60 },
];

/** Uninhabited islands: land to steer round (touching one costs hull). */
export const ISLANDS = [
  { x: 900, y: 800, r: 90 },
  { x: 2100, y: 800, r: 70 },
  { x: 1200, y: 1500, r: 60 },
  { x: 2700, y: 1250, r: 100 },
  { x: 700, y: 2150, r: 50 },
  { x: 1900, y: 2100, r: 80 },
  { x: 3300, y: 1500, r: 55 },
];

/** Shallows: ships can cross them but slow down and scrape the hull. */
export const SHOALS = [
  { x: 1100, y: 1100, r: 130 },
  { x: 2000, y: 1550, r: 110 },
  { x: 2800, y: 450, r: 120 },
  { x: 1400, y: 1950, r: 100 },
  { x: 3000, y: 1700, r: 90 },
  { x: 400, y: 1100, r: 100 },
];

/** The treasure island: the chest lies at `digSpot`, in the cove on the island's west side. */
export const TREASURE_ISLAND = { name: 'Hollow Crown', x: 3200, y: 2000, r: 80, digSpot: { x: 3110, y: 2000 } };

/** Wind: a direction and strength that drift smoothly, with a gust now and then. */
export const WIND = {
  /** The wind the world starts with: blowing toward this angle (east-south-east) at this strength. */
  startAngle: 0.5,
  startStrength: 0.7,
  /** The most the direction swings from its base either side, in radians, and how fast it can turn. */
  swing: 1.1,
  turnRate: 0.12,
  turnPeriod: 38,
  minStrength: 0.35,
  maxStrength: 1,
  strengthPeriod: 24,
  gustChance: 0.004,
  gustBoost: 0.3,
  gustSeconds: 5,
};

/** Sailing: speed comes from the sail's angle to the wind, trim and the cargo's weight. */
export const SAILING = {
  topSpeed: 150,
  /**
   * Speed multiplier by point of sail, from the angle between the ship's heading and the direction
   * the wind blows from: within noGoAngle of dead upwind the sail luffs (upwindFactor), the beam
   * reach is fastest, and running dead downwind is a little slower. Blend smoothly between them.
   */
  noGoAngle: 0.7,
  upwindFactor: 0.12,
  beamFactor: 1,
  downwindFactor: 0.8,
  turnRate: 1.1,
  turnRateAtSpeedZero: 0.35,
  rudderEase: 6,
  acceleration: 60,
  drag: 35,
  trimStep: 0.25,
  trimMin: 0,
  trimMax: 1,
  trimRate: 0.8,
  startTrim: 0.7,
};

/** Cargo: tons in the hold slow the ship and make it ride lower. */
export const CARGO = {
  holdCapacity: 40,
  startCargo: 6,
  /** Each ton cuts top speed by this share. */
  slowPerTon: 0.01,
  maxSlow: 0.45,
  /** Each ton also widens the turning circle by this share. */
  turnPenaltyPerTon: 0.008,
  /** Each crew member weighs this much, in tons. */
  crewWeight: 0.05,
};

/** The player's ship and the cannon trade-off (more guns, less hold). */
export const PLAYER = {
  hull: 100,
  crew: 18,
  maxCrew: 30,
  startGold: 120,
  startGuns: 2,
  maxGuns: 8,
  gunWeight: 1.5,
  repairPerGold: 2,
  crewCost: 12,
  gunCost: 90,
  sailRadius: 16,
};

/** Combat: cannon arcs, reloads, damage, and the enemy's approach-fire-flee behaviour. */
export const COMBAT = {
  range: 360,
  /** Ball speed along the ground: flight time = distance / shotSpeed, clamped to the two bounds below. */
  shotSpeed: 300,
  /** Seconds a ball stays in the air before it splashes (short shots fly shorter). */
  flightMin: 0.6,
  flightMax: 1.6,
  arcHeight: 46,
  reload: 2.6,
  reloadPerCrewBonus: 0.015,
  damagePerGun: 7,
  spread: 0.05,
  hitRadius: 26,
  splashSeconds: 0.7,
  recoilKick: 10,
  shakeSeconds: 0.25,
  /** Rules every enemy shares: sighting, fleeing, how many are afloat, and how the type mix shifts (see enemyTypes). */
  enemy: {
    sightRange: 620,
    fleeHullShare: 0.3,
    /** Enemies afloat at once; they start spread across the chart, never within sightRange of the home port. */
    spawnCount: 4,
    respawnSeconds: 45,
    /** Danger (0..1) = time / dangerSeconds + dangerPerKill per sinking; type weights run from weightStart to weightEnd with it. */
    dangerSeconds: 540,
    dangerPerKill: 0.06,
  },
  /**
   * Enemy types. turnRate in rad/s; a ship closes to fireRange and backs off inside keepRange (px);
   * damage is per gun hit. size scales the drawn hull, beam its width, sails the number of masts.
   */
  enemyTypes: {
    raider: {
      name: 'Raider', hull: 32, crew: 5, guns: 2, topSpeed: 165, turnRate: 1.9, fireRange: 210, keepRange: 120, reload: 2.4,
      aimError: 0.18, damage: 4, lootGold: 40, lootCargo: 2, weightStart: 0.3, weightEnd: 0.25,
      size: 0.85, beam: 0.75, sails: 1, sailScale: 0.8,
    },
    brig: {
      name: 'Brig', hull: 60, crew: 8, guns: 2, topSpeed: 125, turnRate: 1.1, fireRange: 300, keepRange: 220, reload: 3.8,
      aimError: 0.14, damage: 7, lootGold: 60, lootCargo: 3, weightStart: 0.7, weightEnd: 0.35,
      size: 1, beam: 1, sails: 1, sailScale: 1,
    },
    galleon: {
      name: 'Galleon', hull: 130, crew: 18, guns: 3, topSpeed: 85, turnRate: 0.6, fireRange: 390, keepRange: 290, reload: 5.2,
      aimError: 0.12, damage: 10, lootGold: 210, lootCargo: 8, weightStart: 0, weightEnd: 0.4,
      size: 1.4, beam: 1.15, sails: 2, sailScale: 1.05,
    },
  },
  merchant: {
    hull: 40,
    topSpeed: 90,
    lootGold: 90,
    lootCargo: 6,
    count: 3,
    /** Merchants sail between ports and run from a ship that comes within this range. */
    fleeRange: 280,
  },
};

/**
 * Trade: goods with a base price and weight (tons per unit), and each port's price multiplier per
 * good (below 1 = cheap there, buy; above 1 = dear there, sell). Rows follow PORTS by id.
 */
export const TRADE = {
  goods: [
    { id: 'rum', name: 'Rum', basePrice: 24, weight: 1 },
    { id: 'spice', name: 'Spice', basePrice: 48, weight: 1 },
    { id: 'cloth', name: 'Silk', basePrice: 70, weight: 1 },
    { id: 'iron', name: 'Iron', basePrice: 18, weight: 2 },
  ],
  priceByPort: {
    gull: { rum: 0.7, spice: 1.2, cloth: 1.15, iron: 0.9 },
    salt: { rum: 1.3, spice: 0.65, cloth: 1.0, iron: 1.2 },
    lantern: { rum: 1.0, spice: 1.0, cloth: 0.7, iron: 1.4 },
    ember: { rum: 1.4, spice: 1.25, cloth: 1.3, iron: 0.6 },
    marrow: { rum: 0.9, spice: 1.35, cloth: 1.5, iron: 1.1 },
  },
  /** A port pays this share of its listed price when you sell to it (the buy price is the full price). */
  sellMargin: 0.9,
  /** Selling a ton lowers that port's price this much; it climbs back at recoverPerSecond. */
  sellImpact: 0.04,
  buyImpact: 0.03,
  recoverPerSecond: 0.004,
  /** A ship can dock when it is within (port radius + dockRange) of the port's centre and slower than dockMaxSpeed. */
  dockRange: 70,
  dockMaxSpeed: 60,
};

/**
 * The living market (trade.js): each port's price for a good wanders slowly within driftLow..driftHigh
 * of its table price, and now and then a timed event hits one port and one good. All of it follows from
 * the seed and world.time, so one seed always gives the same market.
 */
export const MARKET = {
  driftLow: 0.8,
  driftHigh: 1.25,
  /** Two slow waves per port+good; periods in seconds. */
  driftPeriods: [140, 61],
  /** A new event may start in each slot of slotSeconds (the first slot always has one), with eventChance. */
  slotSeconds: 60,
  eventChance: 0.7,
  /** An event starts up to startJitter into its slot and lasts durationMin..durationMax, so at most two overlap. */
  startJitter: 20,
  durationMin: 70,
  durationMax: 100,
  /** An event's effect eases in and out over this many seconds. */
  rampSeconds: 8,
  shortage: { low: 1.6, high: 2.2 },
  glut: { low: 0.5, high: 0.7 },
  shortageChance: 0.5,
  /** The final price stays within these shares of the table price. */
  floor: 0.35,
  ceiling: 2.6,
};

/**
 * The goal. Win by either route, once docked at the home port (PORTS entry with home: true):
 * sail the chest home (worth treasureGold), or trade until the purse holds winGold. Lose if sunk.
 */
export const GOAL = {
  treasureGold: 1500,
  winGold: 2500,
  digRange: 80,
  digSeconds: 3,
  chestWeight: 8,
  scorePerGold: 1,
  scorePerChestBonus: 1000,
  scorePerSecondUnderPar: 2,
  parSeconds: 600,
};

/**
 * The staged screenshot scenes (shots.js). Offsets are from the player's ship, in chart pixels;
 * the sea view is 980x720, so |dx| up to 490 and |dy| up to 360 is on screen and an enemy at
 * about that edge reads as a sail on the horizon. A ball's `progress` (0 to 1) is how far along
 * its arc it is, so the arc is drawn mid-flight. Heading and wind angles follow the angle rules above.
 */
export const SHOT = {
  start: {
    player: { x: 900, y: 1500, heading: 0.3, trim: 1 },
    /** Open water at chart (560, 1580), lower left: nearest feature is Gull Haven (500, 1800), 228 px away. */
    enemies: [{ dx: -340, dy: 80, heading: -0.1 }],
  },
  play: {
    player: { x: 1700, y: 1150, heading: 5.4, trim: 0.7, cargo: 14, guns: 4, hull: 62, crew: 15, gold: 340 },
    /** A brig on the horizon, far up-left, at chart (1450, 856), screen about (200, 112): nearest feature is the shoal at (1100, 1100), 427 px away. */
    enemies: [{ dx: -250, dy: -294, heading: 0.58, type: 'brig' }],
    /** Arcs in flight: the player's broadside at the near enemy, and that enemy's reply. */
    balls: [
      { from: 'player', to: 0, progress: 0.5 },
      { from: 0, to: 'player', progress: 0.35 },
    ],
  },
  end: {
    gold: 2840,
    chest: true,
    seconds: 512,
    kills: 3,
    docked: 'gull',
  },
};

export const PALETTE = {
  backdrop: '#11141b',
  parchment: '#e9d9b0',
  parchmentDark: '#cdb888',
  parchmentLight: '#f4e9c8',
  seaShallow: '#2f7fa3',
  seaMid: '#1d5b86',
  seaDeep: '#0f3a63',
  seaAbyss: '#0a2744',
  grid: 'rgba(233, 217, 176, 0.14)',
  shoal: '#4ea6b5',
  land: '#d7c48f',
  landEdge: '#6b4f2b',
  palm: '#3f7a46',
  ink: '#2b1d10',
  inkSoft: '#5a4630',
  wake: 'rgba(255, 255, 255, 0.35)',
  wakeFoam: 'rgba(255, 255, 255, 0.13)',
  swell: 'rgba(150, 205, 235, 0.11)',
  splash: '#e8f6ff',
  arc: '#fff3c4',
  arcShadow: 'rgba(0, 0, 0, 0.35)',
  playerSail: '#f7f3e8',
  enemySail: '#2a2a35',
  merchantSail: '#d9b25a',
  merchantStripe: '#b3382c',
  hull: '#6b4220',
  flag: '#c0392b',
  gold: '#f2c94c',
  good: '#6fbf73',
  warn: '#e5534b',
  panel: '#3a2a18',
  panelEdge: '#8a6a3a',
  text: '#f6ecd0',
  muted: '#b9a57a',
};

export const FONT = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'tradewind-ledger.best';

/** Sound: master volume (0..1) and the shortest gap (s) between two plays of the same effect. */
export const AUDIO = { volume: 0.5, minGap: 0.04 };
