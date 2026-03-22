// Boeing 747 builder using human-like placeBlock (walk, look, right-click)
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { GoalNear } = goals;
const vec3 = require('vec3');
const fs = require('fs');

const bot = mineflayer.createBot({ host: 'localhost', port: 25566, username: 'BuilderBot', auth: 'offline', version: '1.21.11' });
bot.loadPlugin(pathfinder);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function isAir(b) { return !b || b.name === 'air' || b.name === 'void_air' || b.name === 'cave_air'; }
const log = msg => { console.log(msg); fs.appendFileSync('/tmp/747_log.txt', msg + '\n'); };

let started = false;
bot.on('spawn', async () => {
  if (started) return; started = true;
  try {
    await sleep(3000);
    const mcData = require('minecraft-data')(bot.version);
    const mv = new Movements(bot, mcData); mv.allowFreeMotion = true;
    mv.canDig = false; // BUG FIX #1: never break blocks while pathfinding
    bot.pathfinder.setMovements(mv);
    bot.chat('/gamemode creative'); await sleep(1000);
    bot.chat('/tp BuilderBot alphasuperduper'); await sleep(3000);

    const PI = require('prismarine-item')(bot.version);
    const mats = {
      white: mcData.itemsByName['white_concrete'],
      gray: mcData.itemsByName['light_gray_concrete'],
      blue: mcData.itemsByName['blue_concrete'],
      glass: mcData.itemsByName['light_blue_stained_glass'],
      dark: mcData.itemsByName['gray_concrete'],
    };

    const p = bot.entity.position.floored();
    const ox = p.x + 15, oy = p.y, oz = p.z;
    log('[747] Origin: ' + ox + ',' + oy + ',' + oz);
    bot.chat('Building 747 block by block!');

    // Generate 747 shape
    const blocks = [];
    for (let z = 0; z < 60; z++) {
      let r = 3; if (z < 8) r = Math.max(1, Math.ceil(z * 3 / 8)); if (z > 52) r = Math.max(1, Math.ceil((60 - z) * 3 / 8));
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d <= r + 0.5 && d >= r - 0.8) { blocks.push({ x: dx, y: dy + 4, z, mat: (dy >= 0 && dy <= 1 && z > 6 && z < 54 && z % 2 === 0) ? 'glass' : 'white' }); }
        if (z < 3 && d <= r) blocks.push({ x: dx, y: dy + 4, z, mat: 'dark' });
      }
      if (r >= 2) for (let dx = -(r - 1); dx <= r - 1; dx++) blocks.push({ x: dx, y: 4 - r + 1, z, mat: 'gray' });
    }
    for (let z = 18; z <= 38; z++) { const s = z >= 22 && z <= 34 ? 18 : (z >= 20 && z <= 36 ? 14 : 10); for (let dx = -s; dx <= s; dx++) if (Math.abs(dx) > 3) blocks.push({ x: dx, y: 3, z, mat: 'gray' }); }
    [{ x: -8, z: 26 }, { x: -14, z: 28 }, { x: 8, z: 26 }, { x: 14, z: 28 }].forEach(ep => { for (let dz = -2; dz <= 2; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (Math.sqrt(dx * dx + dy * dy) <= 1.5) blocks.push({ x: ep.x + dx, y: 1 + dy, z: ep.z + dz, mat: dz === -2 ? 'dark' : 'gray' }); });
    for (let z = 50; z <= 58; z++) { const h = z <= 54 ? 8 : Math.max(2, 8 - (z - 54) * 2); for (let dy = 0; dy < h; dy++) { blocks.push({ x: 0, y: 7 + dy, z, mat: 'blue' }); if (dy < 2) { blocks.push({ x: 1, y: 7 + dy, z, mat: 'blue' }); blocks.push({ x: -1, y: 7 + dy, z, mat: 'blue' }); } } }
    for (let z = 53; z <= 58; z++) { const s = z <= 55 ? 8 : 6; for (let dx = -s; dx <= s; dx++) blocks.push({ x: dx, y: 7, z, mat: 'gray' }); }

    // Deduplicate + sort bottom-up
    const seen = new Set(), unique = [];
    for (const b of blocks) { const k = b.x + ',' + b.y + ',' + b.z; if (!seen.has(k)) { seen.add(k); unique.push(b); } }
    unique.sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
    log('[747] ' + unique.length + ' blocks');

    let placed = 0, failed = 0, curMat = null;

    for (const bl of unique) {
      const target = vec3(ox + bl.x, oy + bl.y, oz + bl.z);
      let ex = bot.blockAt(target);
      if (ex && !isAir(ex)) { placed++; continue; }

      // Find ref
      const dirs = [vec3(0, -1, 0), vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 0, 1), vec3(0, 0, -1), vec3(0, 1, 0)];
      let ref = null, face = null;
      for (const d of dirs) { const r = bot.blockAt(target.plus(d)); if (r && !isAir(r)) { ref = r; face = target.minus(r.position); break; } }

      if (!ref) {
        // Place scaffold below via /setblock, then use it as ref
        bot.chat('/setblock ' + target.x + ' ' + (target.y - 1) + ' ' + target.z + ' smooth_stone');
        await sleep(100);
        ref = bot.blockAt(target.offset(0, -1, 0));
        face = vec3(0, 1, 0);
        if (!ref || isAir(ref)) { failed++; continue; }
      }

      try {
        // BUG FIX #2: if bot is inside or too close to target, move away first
        const botPos = bot.entity.position;
        const dx = Math.abs(botPos.x - target.x);
        const dy = Math.abs(botPos.y - target.y);
        const dz = Math.abs(botPos.z - target.z);
        if (dx < 1 && dy < 2 && dz < 1) {
          // Bot is overlapping the target — tp 3 blocks to the side
          bot.chat('/tp BuilderBot ' + (target.x + 3) + ' ' + (target.y + 1) + ' ' + target.z);
          await sleep(300);
        }

        const dist = bot.entity.position.distanceTo(target);
        if (dist > 4.5) {
          try {
            await bot.pathfinder.goto(new GoalNear(target.x, target.y, target.z, 3));
          } catch(pathErr) {
            // Pathfinder can't reach — tp instead
            bot.chat('/tp BuilderBot ' + (target.x + 3) + ' ' + (target.y + 1) + ' ' + target.z);
            await sleep(300);
          }
          await sleep(80);
        }

        // Equip material
        if (curMat !== bl.mat) {
          const item = mats[bl.mat];
          if (item) { await bot.creative.setInventorySlot(36, new PI(item.id, 64)); await sleep(80); }
          curMat = bl.mat;
        }
        const held = bot.inventory.items().find(i => i.name === mats[bl.mat]?.name);
        if (held) await bot.equip(held, 'hand');

        // Look + place
        const cp = ref.position.offset(0.5, 0.5, 0.5).plus(vec3(face.x * 0.5, face.y * 0.5, face.z * 0.5));
        await bot.lookAt(cp); await sleep(30);
        await bot.placeBlock(ref, face); await sleep(20);

        // Verify
        const check = bot.blockAt(target);
        if (check && !isAir(check)) placed++; else failed++;
      } catch (e) { failed++; }

      if ((placed + failed) % 100 === 0 && placed > 0) {
        log('  [' + placed + '/' + unique.length + '] failed=' + failed);
        bot.chat('Progress: ' + placed + '/' + unique.length);
      }
      await sleep(30);
    }

    log('[747] DONE placed=' + placed + ' failed=' + failed + ' total=' + unique.length);
    bot.chat('747 COMPLETE! ' + placed + ' placed, ' + failed + ' failed');
    bot.chat('/tp alphasuperduper ' + (ox + 25) + ' ' + (oy + 10) + ' ' + (oz + 30) + ' -90 5');
    await sleep(2000);
    bot.quit();
  } catch (e) { log('FATAL: ' + e.message); bot.quit(); }
});
bot.on('error', e => log('Err: ' + e.message));
bot.on('kicked', r => { log('Kicked: ' + JSON.stringify(r)); process.exit(1); });
bot.on('end', () => { log('Done'); process.exit(0); });
