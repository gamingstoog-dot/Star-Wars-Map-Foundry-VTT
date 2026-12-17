/**
 * Procedural plot hooks. Builds adventure seeds from what the map knows about
 * a world: its terrain, who holds it, the faction's nature, rival factions
 * nearby, hyperlanes through the system, its region, notable locations and
 * whether it has been destroyed. Deterministic for a given seed, so every
 * client sees the same suggestions. All text is original.
 */
import { rng, hashString } from "./galaxy-model.js";

const NO_ARTICLE = new Set(["black-sun", "death-watch", "crimson-dawn", "lioaoin", "nightsisters", "partisans"]);
/** "the Galactic Empire", but "Black Sun". */
const the = (f) => (NO_ARTICLE.has(f.id) || /^the\s/i.test(f.name) ? f.name : `the ${f.name}`);
const The = (f) => capFirst(the(f));

const choose = (rand, list) => list[Math.floor(rand() * list.length)];

/* ---------------- word banks ---------------- */

const TERRAIN = {
  desert: { place: ["the dune sea", "a canyon maze", "a salt flat", "an abandoned moisture farm"], hazard: ["a sandstorm that lasts for days", "a krayt-sized predator that hunts by vibration", "a water shortage that has towns at each other's throats"], buried: "half-buried under the sand" },
  ice: { place: ["a glacier field", "an ice-cave network", "a frozen research station", "a snowbound outpost"], hazard: ["a blizzard that grounds every ship", "creatures that hunt in the white-out", "a thaw that is cracking the ice shelf apart"], buried: "frozen into the glacier" },
  ocean: { place: ["a floating city", "a drowned ruin", "an offshore platform", "the deep trenches"], hazard: ["a storm surge that threatens the stilt-towns", "something huge moving below the shipping lanes", "a toxic bloom spreading through the shallows"], buried: "on the sea floor" },
  forest: { place: ["the canopy villages", "the deep forest floor", "a logging camp", "an overgrown temple"], hazard: ["a fire spreading through the canopy", "predators driven out of the deep woods", "a blight killing the oldest trees"], buried: "swallowed by the roots" },
  jungle: { place: ["a vine-choked ruin", "a river settlement", "a research camp", "a step-pyramid in the jungle"], hazard: ["a fever that offworlders catch and locals don't", "flash floods during the long rains", "a swarm that strips everything in its path"], buried: "lost under the canopy" },
  swamp: { place: ["a stilt village", "a sunken bunker", "a fog-bound bayou", "a hermit's hut"], hazard: ["a fog that scrambles sensors", "a sinkhole that swallowed a patrol", "a sickness spreading from the bogs"], buried: "sunk in the bog" },
  lava: { place: ["a mining platform", "a lava-tube colony", "a heat-shielded refinery", "an obsidian fortress"], hazard: ["an eruption due within hours", "a platform losing its repulsors", "toxic ash grounding all traffic"], buried: "entombed in cooled lava" },
  ecumenopolis: { place: ["the undercity", "a senate tower", "an abandoned factory district", "a skylane checkpoint"], hazard: ["a power failure across a whole district", "a gang war spilling onto the upper levels", "a building collapse that exposed something sealed for centuries"], buried: "sealed below the lowest levels" },
  gas: { place: ["a floating gas-mine", "a tibanna refinery", "a cloud-city casino", "a derelict skimmer"], hazard: ["a storm that drags platforms off course", "a reactor leak on a refinery", "pressure creatures rising from the depths"], buried: "drifting in the lower cloud bands" },
  barren: { place: ["a mining outpost", "a cratered landing field", "a listening post", "an automated foundry"], hazard: ["a micrometeor storm", "air supplies running out at the outpost", "a cave-in deep in the mine"], buried: "under the regolith" },
  grassland: { place: ["a ranching town", "the open plains", "a market town", "a standing-stone circle"], hazard: ["a stampede of herd beasts", "a drought that has ruined the harvest", "raiders hitting outlying farms"], buried: "beneath the grass sea" },
  rocky: { place: ["a canyon settlement", "a mesa fortress", "a quarry town", "a cliffside monastery"], hazard: ["rockslides that cut off the pass", "tremors waking something below", "a mine collapse with survivors trapped"], buried: "deep inside the canyon walls" },
  crystal: { place: ["a crystal city", "a mining guildhall", "a resonance cave", "a glassy plateau"], hazard: ["crystals that sing and drive people mad", "a cascade fracture spreading across the plateau", "crystal storms that shred hulls"], buried: "grown over by crystal" },
  fungal: { place: ["a spore-forest", "a farming station", "a glowing grotto", "a medical outpost"], hazard: ["spores that cause vivid hallucinations", "plants that move at night", "a bloom season that chokes the air"], buried: "overgrown by fungus" },
  tropical: { place: ["a resort island", "a lagoon base", "a reef village", "a beachside spaceport"], hazard: ["a cyclone bearing down on the islands", "a reef predator taking swimmers", "a shield or weather-control failure"], buried: "beneath the lagoon" },
  toxic: { place: ["a factory city", "a filtration dome", "a waste processing site", "a smog-choked spaceport"], hazard: ["a chemical spill spreading downwind", "filter failures in the domes", "mutated scavengers in the waste fields"], buried: "under the industrial waste" }
};

const CARGO = ["a crate of military-grade blasters", "a medical shipment", "a datacore of encrypted shipping records", "a stolen prototype droid", "a refugee family with forged papers", "a shipment of spice", "an ancient artefact", "a captured spy", "a crate of rare kyber shards", "a ransom in untraceable credits"];
const NPC = ["a disgraced officer", "a retired smuggler", "an idealistic young senator", "a droid with a wiped memory and one surviving file", "a bounty hunter with a conscience", "a nervous accountant", "a local mystic", "a deserter", "a scavenger child", "a famous racer past their prime"];
const TWIST = ["but the client is lying about who they work for", "but someone else is being paid to make sure it fails", "but the target is a friend of one of the crew", "but the local authorities are already on their way", "but it is a test, and someone important is watching", "but the cargo is alive"];

const BY_TYPE = {
  government: [
    (c) => `A ${c.faction.name} official on ${c.planet} offers amnesty for past crimes in exchange for one deniable job.`,
    (c) => `An inspection tour from ${the(c.faction)} is coming to ${c.planet}, and the local governor needs the crew to hide something before it arrives.`,
    (c) => `Census droids on ${c.planet} have started flagging people at random, and one of the crew's contacts has vanished after being flagged.`
  ],
  military: [
    (c) => `${The(c.faction)} forces on ${c.planet} are conscripting pilots; the crew's ship and anyone aboard are now 'requisitioned'.`,
    (c) => `A garrison commander on ${c.planet} is quietly selling weapons out of the armoury and needs buyers who won't talk.`,
    (c) => `A ${c.faction.name} warship has gone silent in orbit over ${c.planet}, and its escape pods are scattered across ${c.place}.`
  ],
  criminal: [
    (c) => `A ${c.faction.name} enforcer on ${c.planet} calls in a debt one of the crew didn't know they owed.`,
    (c) => `Two ${c.faction.name} lieutenants on ${c.planet} are fighting over succession, and both want the crew on their side by tonight.`,
    (c) => `A ${c.faction.name} vault on ${c.planet} holds ${choose(c.rand, CARGO)}, and an insider is selling the security codes.`
  ],
  corporate: [
    (c) => `A ${c.faction.name} auditor on ${c.planet} has found something in the ledgers and needs protection before she files her report.`,
    (c) => `Workers at ${c.place} on ${c.planet} are striking, and ${the(c.faction)} has hired strikebreakers. Both sides want to hire the crew.`,
    (c) => `${The(c.faction)} wants a rival's research stolen from ${c.place}; the pay is generous, the deadline is not.`
  ],
  insurgent: [
    (c) => `A ${c.faction.name} cell on ${c.planet} needs ${choose(c.rand, CARGO)} moved past a checkpoint by dawn.`,
    (c) => `Someone in the ${c.faction.name} cell on ${c.planet} is an informer, and the crew are asked to find out who without tipping them off.`,
    (c) => `A ${c.faction.name} leader on ${c.planet} wants to stage a raid that will make the news, and civilians are in the way.`
  ],
  religious: [
    (c) => `${The(c.faction)} on ${c.planet} demand an offering that the crew happen to be carrying.`,
    (c) => `A pilgrim begs the crew to take her to a shrine at ${c.place}, which ${the(c.faction)} have sworn to keep closed.`
  ],
  hive: [
    (c) => `A ${c.faction.name} swarm has gone quiet around ${c.planet}. Traders say that is when it is most dangerous.`,
    (c) => `Researchers want a live ${c.faction.name} drone from ${c.planet} and are paying far too much for it.`
  ],
  independent: [
    (c) => `${c.planet}'s neutral government is being courted by two powers, and a delegate wants the crew to find out which one is bribing whom.`,
    (c) => `A trade fair on ${c.planet} draws buyers from across the sector, and someone is planning to rob all of them at once.`
  ]
};

const SPECIFIC = {
  "old-republic:galactic-republic": [(c) => `A Republic patrol near ${c.planet} has lost contact with its Jedi liaison, and the last report mentioned Sith agents.`, (c) => `Refugees from the Outer Rim are pouring into ${c.planet}, and someone is selling them forged Republic papers.`],
  "sith-empire-revan": [(c) => `A Sith officer on ${c.planet} is quietly loyal to Revan rather than Malak, and wants proof that Revan is still alive.`, (c) => `Sith troops on ${c.planet} are rounding up anyone strong in the Force. A family needs to get their child out tonight.`],
  "the-exchange": [(c) => `An Exchange boss on ${c.planet} wants a rival's shipment of spice delivered to the wrong buyer.`, (c) => `The Exchange holds the debt of half the dockworkers on ${c.planet}, and one of them has just stolen the ledger.`],
  czerka: [(c) => `Czerka's operation on ${c.planet} is hiring guards, no questions asked. The last group never came back from ${c.place}.`, (c) => `A Czerka accountant on ${c.planet} has found proof that the company sells slaves, and needs to get it to the Republic.`],
  selkath: [(c) => `A Selkath judge on ${c.planet} needs an outsider to investigate a killing that both the Republic and the Sith deny.`],
  "jedi-order": [(c) => `A Padawan from ${c.planet} has run away to join the war, and the Council wants them back before they find the wrong side.`],
  "galactic-empire": [(c) => `A stormtrooper on ${c.planet} wants to desert and will trade patrol schedules for passage off-world.`, (c) => `An Imperial survey team on ${c.planet} is mapping ${c.place} for reasons nobody will explain.`],
  "rebel-alliance": [(c) => `A Rebel contact on ${c.planet} needs a ship to evacuate a safehouse that has just been compromised.`],
  "galactic-republic": [(c) => `A clone squad on ${c.planet} has lost its Jedi commander and is acting on orders that no longer make sense.`],
  separatists: [(c) => `A Separatist droid factory on ${c.planet} keeps running even though its owners fled months ago.`],
  "hutt-cartel": [(c) => `A Hutt on ${c.planet} is throwing a party for every scoundrel in the sector. Invitations are not optional.`],
  "chiss-ascendancy": [(c) => `A Chiss patrol picks up the crew near ${c.planet}; they will be released, if they agree to carry a message deeper into the Unknown Regions.`],
  "pyke-syndicate": [(c) => `A Pyke spice shipment through ${c.system} is short, and the Pykes suspect the crew's last employer.`],
  "black-sun": [(c) => `A Black Sun vigo on ${c.planet} wants a rival vigo's accountant alive, and his ledgers intact.`],
  "mandalorian": [(c) => `A Mandalorian clan on ${c.planet} challenges one of the crew to single combat over an old insult.`],
  "corporate-sector-authority": [(c) => `Security Police on ${c.planet} impound the crew's ship over a 'licensing violation'. The fine is ruinous; the alternative is a job.`]
};

const REGION = {
  "Unknown Regions": [(c) => `A navigator on ${c.planet} claims to know a stable route deeper into the Unknown Regions, and wants a crew brave enough to fly it.`, (c) => `A ship that left ${c.planet} ten years ago has just come back, and its crew have not aged a day.`],
  "Wild Space": [(c) => `Colonists on ${c.planet} have never seen a Core World, and they are suspicious of anyone who has.`, (c) => `A distress call from beyond ${c.planet} repeats coordinates that are not on any chart.`],
  "Outer Rim": [(c) => `The nearest law to ${c.planet} is days away, and a town has hired the crew as temporary marshals.`],
  "Mid Rim": [(c) => `A freighter captain on ${c.planet} needs a crew for one run and cannot say why her last crew quit.`],
  "Hutt Space": [(c) => `An escaped slave on ${c.planet} begs for passage out of Hutt Space, with a Hutt bounty already on her head.`],
  "Core Worlds": [(c) => `A noble house on ${c.planet} needs a scandal buried before the social season opens.`],
  "Deep Core": [(c) => `Hyperspace routes near ${c.planet} shift without warning, and a navigator who can read them is missing.`]
};

const NO_FACTION = [
  (c) => `No one claims ${c.planet}, which is exactly why ${choose(c.rand, NPC)} is hiding there.`,
  (c) => `Prospectors racing to stake claims on ${c.planet} have started shooting each other.`
];

const DESTROYED = [
  (c) => `Salvagers are picking through the remains of ${c.planet}. One of them has found a sealed vault, and wants help opening it before the others notice.`,
  (c) => `Survivors from ${c.planet} who were off-world on the day it died want the crew to recover a family archive from the debris.`,
  (c) => `Someone is broadcasting from inside the debris field of ${c.planet}, using a code that went out of use years ago.`
];

/* ---------------- generator ---------------- */

/**
 * @param ctx  { planet, system, type, region, faction, rivals:[faction], lanes:[name], features:[name], destroyed, isMoon, parent }
 * @param seed number
 * @param count how many hooks
 */
export function generateHooks(ctx, seed = 0, count = 3) {
  const rand = rng(hashString(`${ctx.id}|${ctx.preset}|${seed}`));
  const terrain = TERRAIN[ctx.type] ?? TERRAIN.barren;
  const c = {
    ...ctx,
    rand,
    place: ctx.features?.length && rand() < 0.6 ? choose(rand, ctx.features) : choose(rand, terrain.place)
  };

  const pools = [];
  if (ctx.destroyed) pools.push(DESTROYED);
  else {
    // who holds it
    if (c.faction) {
      const specific = SPECIFIC[`${c.preset}:${c.faction.id}`] ?? SPECIFIC[c.faction.id] ?? [];
      pools.push([...specific, ...(BY_TYPE[c.faction.type] ?? BY_TYPE.independent)]);
    } else pools.push(NO_FACTION);

    // the land itself
    pools.push([
      (x) => `${capFirst(choose(rand, terrain.hazard))} strands ${choose(rand, NPC)} at ${x.place} on ${x.planet}, and someone is paying well to get them out.`,
      (x) => `A survey team on ${x.planet} found something ${terrain.buried}. The team stopped reporting two days later.`,
      (x) => `${capFirst(choose(rand, NPC))} needs ${choose(rand, CARGO)} delivered to ${x.place} on ${x.planet}, ${choose(rand, TWIST)}.`,
      (x) => `Locals at ${x.place} on ${x.planet} say ${choose(rand, terrain.hazard)} is coming, and the authorities refuse to evacuate.`
    ]);

    // the neighbourhood: rivals, hyperlanes, region
    const near = [];
    if (c.rivals?.length) {
      const rival = choose(rand, c.rivals);
      near.push((x) => `${x.faction ? The(x.faction) : "The locals"} and ${the(rival)} both claim the space around ${x.system}. A border incident near ${x.planet} could start a war, and someone wants it to.`);
      near.push((x) => `An agent of ${the(rival)} on ${x.planet} wants to defect, and needs the crew to fake her death first.`);
    }
    if (c.lanes?.length) {
      const lane = choose(rand, c.lanes);
      near.push((x) => `Pirates are hitting convoys on the ${lane} near ${x.system}, and they always know the cargo manifests in advance.`);
      near.push((x) => `A navigation buoy on the ${lane} outside ${x.system} has been tampered with, and ships are dropping out of hyperspace in the wrong place.`);
    }
    near.push(...(REGION[c.region] ?? []));
    if (c.isMoon && c.parent) near.push((x) => `A smuggler uses ${x.planet}'s orbit around ${x.parent} to slip past sensors, and has left something valuable hidden there.`);
    pools.push(near.length ? near : [(x) => `${capFirst(choose(rand, NPC))} arrives on ${x.planet} looking for the crew by name.`]);
  }

  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < 40) {
    const pool = pools[out.length % pools.length];
    const text = choose(rand, pool)(c);
    if (!out.includes(text)) out.push(text);
  }
  return out;
}

function capFirst(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
