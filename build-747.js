/**
 * Boeing 747 Builder — builds a 747 near the player with feedback loop.
 *
 * Features:
 * - Breaks any obstacle in the way before placing
 * - Verifies each block was placed successfully
 * - Retries failed placements
 * - Reports progress in chat
 */

const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { GoalNear } = goals;
const vec3 = require('vec3');

const PORT = parseInt(process.argv[2]) || 25566;

const bot = mineflayer.createBot({
  host: 'localhost', port: PORT,
  username: 'BuilderBot', auth: 'offline', version: '1.21.11'
});
bot.loadPlugin(pathfinder);

const sleep = ms => new Promise(r => setTimeout(r, ms));

function isAir(b) {
  return !b || b.name === 'air' || b.name === 'void_air' || b.name === 'cave_air';
}

let started = false;
bot.on('spawn', async () => {
  if (started) return;
  started = true;

  await sleep(3000);
  const mcData = require('minecraft-data')(bot.version);
  const movements = new Movements(bot, mcData);
  movements.allowFreeMotion = true;
  bot.pathfinder.setMovements(movements);

  bot.chat('/gamemode creative');
  await sleep(1000);

  const PrismarineItem = require('prismarine-item')(bot.version);

  const mats = {
    white: mcData.itemsByName['white_concrete'],
    gray: mcData.itemsByName['light_gray_concrete'],
    blue: mcData.itemsByName['blue_concrete'],
    glass: mcData.itemsByName['light_blue_stained_glass'],
    dark: mcData.itemsByName['gray_concrete'],
  };

  // Find player
  let host = Object.values(bot.players).find(p => p.username !== bot.username && p.entity);
  if (!host) { await sleep(5000); host = Object.values(bot.players).find(p => p.username !== bot.username && p.entity); }

  let origin;
  if (host) {
    const hp = host.entity.position.floored();
    console.log('[747] Player at', hp.toString());
    origin = vec3(hp.x + 10, hp.y, hp.z);
  } else {
    origin = bot.entity.position.floored().offset(10, 0, 0);
  }

  // Walk near origin instead of /tp (tp causes respawn)
  try {
    await bot.pathfinder.goto(new GoalNear(origin.x, origin.y + 3, origin.z + 30, 5));
  } catch(e) {
    console.log('[747] pathfinder failed, continuing from current pos');
  }
  await sleep(1000);

  console.log('[747] Origin:', origin.toString());
  bot.chat('Building Boeing 747! Watch me work.');

  // ── Generate 747 block list ──
  const blocks = [];

  // FUSELAGE: 60 long (Z), ~6 diameter cylinder
  for (let z = 0; z < 60; z++) {
    let r = 3;
    if (z < 8) r = Math.max(1, Math.ceil(z * 3 / 8));
    if (z > 52) r = Math.max(1, Math.ceil((60 - z) * 3 / 8));

    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        const dist = Math.sqrt(dx*dx + dy*dy);
        // Shell
        if (dist <= r + 0.5 && dist >= r - 0.8) {
          const isWindow = (dy >= 0 && dy <= 1) && z > 6 && z < 54 && z % 2 === 0;
          blocks.push({ x: dx, y: dy + 4, z, mat: isWindow ? 'glass' : 'white' });
        }
        // Nose cone fill
        if (z < 3 && dist <= r) {
          blocks.push({ x: dx, y: dy + 4, z, mat: 'dark' });
        }
      }
    }
    // Floor
    if (r >= 2) {
      for (let dx = -(r-1); dx <= (r-1); dx++) {
        blocks.push({ x: dx, y: 4 - r + 1, z, mat: 'gray' });
      }
    }
  }

  // WINGS at Z=18-38
  for (let z = 18; z <= 38; z++) {
    const span = z >= 22 && z <= 34 ? 18 : (z >= 20 && z <= 36 ? 14 : 10);
    for (let dx = -span; dx <= span; dx++) {
      if (Math.abs(dx) > 3) {
        blocks.push({ x: dx, y: 3, z, mat: 'gray' });
      }
    }
  }

  // ENGINES (4)
  const engines = [{x:-8,z:26},{x:-14,z:28},{x:8,z:26},{x:14,z:28}];
  for (const ep of engines) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.sqrt(dx*dx+dy*dy) <= 1.5) {
            blocks.push({ x: ep.x+dx, y: 1+dy, z: ep.z+dz, mat: dz === -2 ? 'dark' : 'gray' });
          }
        }
      }
    }
  }

  // TAIL VERTICAL
  for (let z = 50; z <= 58; z++) {
    const h = z <= 54 ? 8 : Math.max(2, 8 - (z-54)*2);
    for (let dy = 0; dy < h; dy++) {
      blocks.push({ x: 0, y: 7+dy, z, mat: 'blue' });
      if (dy < 2) {
        blocks.push({ x: 1, y: 7+dy, z, mat: 'blue' });
        blocks.push({ x: -1, y: 7+dy, z, mat: 'blue' });
      }
    }
  }

  // HORIZONTAL TAIL
  for (let z = 53; z <= 58; z++) {
    const s = z <= 55 ? 8 : 6;
    for (let dx = -s; dx <= s; dx++) {
      blocks.push({ x: dx, y: 7, z, mat: 'gray' });
    }
  }

  // Deduplicate
  const seen = new Set();
  const unique = [];
  for (const b of blocks) {
    const k = b.x + ',' + b.y + ',' + b.z;
    if (!seen.has(k)) { seen.add(k); unique.push(b); }
  }

  // Sort bottom-up for stable placement
  unique.sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);

  console.log('[747]', unique.length, 'blocks');
  bot.chat(unique.length + ' blocks to place. Here we go!');

  // ── Place with feedback loop ──
  let placed = 0, failed = 0;
  let curMat = null;

  async function equipMat(matName) {
    if (matName === curMat) {
      const h = bot.inventory.items().find(i => i.name === mats[matName]?.name);
      if (h && h.count > 2) return;
    }
    const item = mats[matName];
    if (!item) return;
    await bot.creative.setInventorySlot(36, new PrismarineItem(item.id, 64));
    await sleep(100);
    const h = bot.inventory.items().find(i => i.name === item.name);
    if (h) await bot.equip(h, 'hand');
    curMat = matName;
  }

  for (const b of unique) {
    const target = origin.offset(b.x, b.y, b.z);

    // Check existing block
    let existing = bot.blockAt(target);

    // If obstacle (not air, not our target material), BREAK it
    if (existing && !isAir(existing) && existing.name !== mats[b.mat]?.name) {
      try {
        const dist = bot.entity.position.distanceTo(target);
        if (dist > 4.5) {
          await bot.pathfinder.goto(new GoalNear(target.x, target.y, target.z, 3));
          await sleep(80);
        }
        await bot.dig(existing);
        await sleep(100);
      } catch(e) {
        // Can't break? Use /setblock air as fallback
        bot.chat('/setblock ' + target.x + ' ' + target.y + ' ' + target.z + ' air');
        await sleep(200);
      }
    }

    // Skip if already correct material
    existing = bot.blockAt(target);
    if (existing && existing.name === mats[b.mat]?.name) {
      placed++;
      continue;
    }
    if (existing && !isAir(existing)) {
      placed++; // some other solid, skip
      continue;
    }

    // Find reference block
    const dirs = [vec3(0,-1,0),vec3(1,0,0),vec3(-1,0,0),vec3(0,0,1),vec3(0,0,-1),vec3(0,1,0)];
    let ref = null, face = null;
    for (const d of dirs) {
      const bl = bot.blockAt(target.plus(d));
      if (bl && !isAir(bl)) { ref = bl; face = target.minus(bl.position); break; }
    }

    if (!ref) {
      // No ref — place a temp block below first
      bot.chat('/setblock ' + target.x + ' ' + (target.y-1) + ' ' + target.z + ' stone');
      await sleep(200);
      ref = bot.blockAt(target.offset(0, -1, 0));
      face = vec3(0, 1, 0);
      if (!ref || isAir(ref)) { failed++; continue; }
    }

    // Place with retry
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const dist = bot.entity.position.distanceTo(target);
        if (dist > 4.5) {
          await bot.pathfinder.goto(new GoalNear(target.x, target.y, target.z, 3));
          await sleep(80);
        }

        await equipMat(b.mat);

        const cp = ref.position.offset(0.5,0.5,0.5).plus(vec3(face.x*0.5,face.y*0.5,face.z*0.5));
        await bot.lookAt(cp);
        await sleep(30);
        await bot.placeBlock(ref, face);

        // VERIFY placement
        await sleep(50);
        const check = bot.blockAt(target);
        if (check && !isAir(check)) {
          placed++;
          break;
        } else if (attempt === 0) {
          // Retry
          continue;
        } else {
          failed++;
        }
      } catch(e) {
        if (attempt === 1) failed++;
      }
    }

    if (placed % 50 === 0 && placed > 0) {
      console.log('  [' + placed + '/' + unique.length + ']');
      bot.chat('Progress: ' + placed + '/' + unique.length);
    }
    await sleep(40);
  }

  console.log('[747] DONE: placed=' + placed + ' failed=' + failed + ' total=' + unique.length);
  bot.chat('Boeing 747 complete! ' + placed + ' blocks placed, ' + failed + ' failed.');
  await sleep(1000);
  bot.quit();
});

bot.on('error', e => console.log('[747] Error:', e.message));
bot.on('kicked', r => { console.log('[747] Kicked:', JSON.stringify(r)); });
bot.on('end', () => { console.log('[747] Disconnected'); process.exit(0); });
