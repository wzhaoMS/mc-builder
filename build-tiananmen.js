// Tiananmen Gate builder — human-like placeBlock with bug fixes
// Red walls, yellow roof, arched gates, portrait frame
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { GoalNear } = goals;
const vec3 = require('vec3');
const fs = require('fs');

const bot = mineflayer.createBot({ host: 'localhost', port: 25566, username: 'BuilderBot', auth: 'offline', version: '1.21.11' });
bot.loadPlugin(pathfinder);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function isAir(b) { return !b || b.name === 'air' || b.name === 'void_air' || b.name === 'cave_air'; }
const log = msg => { console.log(msg); fs.appendFileSync('/tmp/tiananmen_log.txt', msg + '\n'); };

let started = false;
bot.on('spawn', async () => {
  if (started) return; started = true;
  try {
    await sleep(3000);
    const mcData = require('minecraft-data')(bot.version);
    const mv = new Movements(bot, mcData);
    mv.allowFreeMotion = true;
    mv.canDig = false; // BUG FIX #1
    bot.pathfinder.setMovements(mv);
    bot.chat('/gamemode creative'); await sleep(1000);
    bot.chat('/tp BuilderBot alphasuperduper'); await sleep(3000);

    const PI = require('prismarine-item')(bot.version);
    const mats = {
      red: mcData.itemsByName['red_concrete'],
      darkred: mcData.itemsByName['red_terracotta'],
      yellow: mcData.itemsByName['yellow_concrete'],
      gold: mcData.itemsByName['gold_block'],
      white: mcData.itemsByName['white_concrete'],
      gray: mcData.itemsByName['light_gray_concrete'],
      dark: mcData.itemsByName['gray_concrete'],
      brown: mcData.itemsByName['dark_oak_planks'],
    };

    const p = bot.entity.position.floored();
    const ox = p.x + 20, oy = p.y, oz = p.z;
    log('[TM] Origin: ' + ox + ',' + oy + ',' + oz);
    bot.chat('Building Tiananmen Gate!');

    // Generate Tiananmen shape
    // Dimensions: 40 wide (X), 20 deep (Z), ~25 tall (Y)
    const W = 40, D = 12, wallH = 12, roofH = 6;
    const blocks = [];

    // === BASE PLATFORM (white marble, 2 blocks tall) ===
    for (let dx = -W/2; dx <= W/2; dx++) {
      for (let dz = 0; dz < D + 4; dz++) {
        blocks.push({ x: dx, y: 0, z: dz, mat: 'white' });
        blocks.push({ x: dx, y: 1, z: dz, mat: 'white' });
      }
    }

    // === RED WALLS (on top of platform) ===
    for (let dy = 2; dy < 2 + wallH; dy++) {
      // Front wall (z=0)
      for (let dx = -W/2; dx <= W/2; dx++) {
        // 5 arched gates at positions
        const gatePositions = [-16, -8, 0, 8, 16];
        const gateWidth = 3;
        let isGate = false;
        for (const gx of gatePositions) {
          if (Math.abs(dx - gx) <= gateWidth / 2 && dy < 2 + 6) {
            isGate = true;
            // Arch top
            if (dy === 2 + 5 && Math.abs(dx - gx) <= 1) isGate = false;
          }
        }
        if (!isGate) {
          blocks.push({ x: dx, y: dy, z: 0, mat: 'red' });
        }
      }
      // Back wall
      for (let dx = -W/2; dx <= W/2; dx++) {
        blocks.push({ x: dx, y: dy, z: D, mat: 'red' });
      }
      // Side walls
      for (let dz = 0; dz <= D; dz++) {
        blocks.push({ x: -W/2, y: dy, z: dz, mat: 'red' });
        blocks.push({ x: W/2, y: dy, z: dz, mat: 'red' });
      }
    }

    // === YELLOW ROOF (double-eave Chinese style) ===
    const roofBase = 2 + wallH;
    // Lower eave — extends outward
    for (let dx = -W/2 - 2; dx <= W/2 + 2; dx++) {
      for (let dz = -2; dz < D + 4; dz++) {
        blocks.push({ x: dx, y: roofBase, z: dz, mat: 'yellow' });
      }
    }
    // Roof slope layers
    for (let layer = 1; layer <= roofH; layer++) {
      const inset = layer;
      for (let dx = -W/2 - 2 + inset; dx <= W/2 + 2 - inset; dx++) {
        for (let dz = -2 + inset; dz < D + 4 - inset; dz++) {
          // Only edges for roof shape
          const isEdgeX = (Math.abs(dx) >= W/2 + 2 - inset - 1);
          const isEdgeZ = (dz <= -2 + inset || dz >= D + 3 - inset);
          if (isEdgeX || isEdgeZ || layer <= 2) {
            blocks.push({ x: dx, y: roofBase + layer, z: dz, mat: 'yellow' });
          }
        }
      }
    }
    // Ridge line on top
    for (let dx = -W/2 + 4; dx <= W/2 - 4; dx++) {
      blocks.push({ x: dx, y: roofBase + roofH + 1, z: D/2, mat: 'gold' });
    }

    // === PORTRAIT FRAME (center of front wall) ===
    for (let dy = 4; dy <= 10; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (dy === 4 || dy === 10 || dx === -3 || dx === 3) {
          blocks.push({ x: dx, y: dy, z: -1, mat: 'gold' });
        } else {
          blocks.push({ x: dx, y: dy, z: -1, mat: 'darkred' });
        }
      }
    }

    // === LANTERNS (red blocks on front, flanking gates) ===
    for (const gx of [-12, -4, 4, 12]) {
      for (let dy = 8; dy <= 11; dy++) {
        blocks.push({ x: gx, y: dy, z: -1, mat: 'red' });
      }
    }

    // === COLUMNS (dark pillars at gates) ===
    for (const gx of [-16, -8, 0, 8, 16]) {
      for (let dx of [gx - 2, gx + 2]) {
        for (let dy = 2; dy < 2 + wallH; dy++) {
          blocks.push({ x: dx, y: dy, z: 1, mat: 'dark' });
        }
      }
    }

    // Deduplicate + sort bottom-up
    const seen = new Set(), unique = [];
    for (const b of blocks) {
      const k = Math.round(b.x) + ',' + b.y + ',' + b.z;
      if (!seen.has(k)) { seen.add(k); unique.push({ x: Math.round(b.x), y: b.y, z: b.z, mat: b.mat }); }
    }
    unique.sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
    log('[TM] ' + unique.length + ' blocks');

    let placed = 0, failed = 0, curMat = null;

    for (const bl of unique) {
      const target = vec3(ox + bl.x, oy + bl.y, oz + bl.z);
      let ex = bot.blockAt(target);
      if (ex && !isAir(ex)) { placed++; continue; }

      const dirs = [vec3(0, -1, 0), vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 0, 1), vec3(0, 0, -1), vec3(0, 1, 0)];
      let ref = null, face = null;
      for (const d of dirs) { const r = bot.blockAt(target.plus(d)); if (r && !isAir(r)) { ref = r; face = target.minus(r.position); break; } }

      if (!ref) {
        bot.chat('/setblock ' + target.x + ' ' + (target.y - 1) + ' ' + target.z + ' smooth_stone');
        await sleep(100);
        ref = bot.blockAt(target.offset(0, -1, 0));
        face = vec3(0, 1, 0);
        if (!ref || isAir(ref)) { failed++; continue; }
      }

      try {
        // BUG FIX #2: move away if too close
        const bp = bot.entity.position;
        if (Math.abs(bp.x - target.x) < 1 && Math.abs(bp.y - target.y) < 2 && Math.abs(bp.z - target.z) < 1) {
          bot.chat('/tp BuilderBot ' + (target.x + 3) + ' ' + (target.y + 1) + ' ' + target.z);
          await sleep(300);
        }

        const dist = bot.entity.position.distanceTo(target);
        if (dist > 4.5) {
          try { await bot.pathfinder.goto(new GoalNear(target.x, target.y, target.z, 3)); }
          catch (e) { bot.chat('/tp BuilderBot ' + (target.x + 3) + ' ' + (target.y + 1) + ' ' + target.z); await sleep(300); }
          await sleep(80);
        }

        if (curMat !== bl.mat) {
          const item = mats[bl.mat];
          if (item) { await bot.creative.setInventorySlot(36, new PI(item.id, 64)); await sleep(80); }
          curMat = bl.mat;
        }
        const held = bot.inventory.items().find(i => i.name === mats[bl.mat]?.name);
        if (held) await bot.equip(held, 'hand');

        const cp = ref.position.offset(0.5, 0.5, 0.5).plus(vec3(face.x * 0.5, face.y * 0.5, face.z * 0.5));
        await bot.lookAt(cp); await sleep(30);
        await bot.placeBlock(ref, face); await sleep(20);

        const check = bot.blockAt(target);
        if (check && !isAir(check)) placed++; else failed++;
      } catch (e) { failed++; }

      if ((placed + failed) % 100 === 0 && placed > 0) {
        log('  [' + placed + '/' + unique.length + '] failed=' + failed);
        bot.chat('Progress: ' + placed + '/' + unique.length);
      }
      await sleep(30);
    }

    log('[TM] DONE placed=' + placed + ' failed=' + failed + ' total=' + unique.length);
    bot.chat('Tiananmen Gate COMPLETE! ' + placed + ' placed');
    bot.chat('/tp alphasuperduper ' + (ox) + ' ' + (oy + 15) + ' ' + (oz - 20) + ' 0 10');
    await sleep(2000);
    bot.quit();
  } catch (e) { log('FATAL: ' + e.message); bot.quit(); }
});
bot.on('error', e => log('Err: ' + e.message));
bot.on('kicked', r => { log('Kicked: ' + JSON.stringify(r)); process.exit(1); });
bot.on('end', () => { log('Done'); process.exit(0); });
