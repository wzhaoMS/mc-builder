// Shanghai Lujiazui Skyline — 3 iconic skyscrapers
// Hybrid: /fill for main bodies, placeBlock for details
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { GoalNear } = goals;
const vec3 = require('vec3');
const fs = require('fs');

const bot = mineflayer.createBot({ host: 'localhost', port: 25566, username: 'BuilderBot', auth: 'offline', version: '1.21.11' });
bot.loadPlugin(pathfinder);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function isAir(b) { return !b || b.name === 'air' || b.name === 'void_air' || b.name === 'cave_air'; }
const log = msg => { console.log(msg); fs.appendFileSync('/tmp/lujiazui_log.txt', msg + '\n'); };

// Bulk fill helper — uses /fill command (fast, not human-like)
async function fill(x1,y1,z1,x2,y2,z2,block) {
  bot.chat(`/fill ${x1} ${y1} ${z1} ${x2} ${y2} ${z2} ${block}`);
  await sleep(100);
}

// Human-like single block placement
const PI_MOD = {}; let curMat = null;
async function placeHuman(target, matName, mcData) {
  let ex = bot.blockAt(target);
  if (ex && !isAir(ex)) return true;

  const dirs = [vec3(0,-1,0),vec3(1,0,0),vec3(-1,0,0),vec3(0,0,1),vec3(0,0,-1),vec3(0,1,0)];
  let ref = null, face = null;
  for (const d of dirs) { const r = bot.blockAt(target.plus(d)); if (r && !isAir(r)) { ref = r; face = target.minus(r.position); break; } }
  if (!ref) {
    bot.chat('/setblock ' + target.x + ' ' + (target.y-1) + ' ' + target.z + ' smooth_stone');
    await sleep(100);
    ref = bot.blockAt(target.offset(0,-1,0)); face = vec3(0,1,0);
    if (!ref || isAir(ref)) return false;
  }

  const bp = bot.entity.position;
  if (Math.abs(bp.x-target.x)<1 && Math.abs(bp.y-target.y)<2 && Math.abs(bp.z-target.z)<1) {
    bot.chat('/tp BuilderBot '+(target.x+3)+' '+(target.y+1)+' '+target.z);
    await sleep(300);
  }
  const dist = bot.entity.position.distanceTo(target);
  if (dist > 4.5) {
    try { await bot.pathfinder.goto(new GoalNear(target.x,target.y,target.z,3)); }
    catch(e) { bot.chat('/tp BuilderBot '+(target.x+3)+' '+(target.y+1)+' '+target.z); await sleep(300); }
    await sleep(60);
  }

  if (curMat !== matName) {
    const item = mcData.itemsByName[matName];
    if (item) {
      if (!PI_MOD.PI) PI_MOD.PI = require('prismarine-item')(bot.version);
      await bot.creative.setInventorySlot(36, new PI_MOD.PI(item.id, 64));
      await sleep(60);
    }
    curMat = matName;
  }
  const held = bot.inventory.items().find(i => i.name === matName);
  if (held) await bot.equip(held, 'hand');

  const cp = ref.position.offset(0.5,0.5,0.5).plus(vec3(face.x*0.5,face.y*0.5,face.z*0.5));
  await bot.lookAt(cp); await sleep(20);
  await bot.placeBlock(ref, face); await sleep(20);
  return true;
}

let started = false;
bot.on('spawn', async () => {
  if (started) return; started = true;
  try {
    await sleep(3000);
    const mcData = require('minecraft-data')(bot.version);
    const mv = new Movements(bot, mcData); mv.allowFreeMotion = true; mv.canDig = false;
    bot.pathfinder.setMovements(mv);
    bot.chat('/gamemode creative'); await sleep(1000);
    bot.chat('/tp BuilderBot alphasuperduper'); await sleep(3000);

    const p = bot.entity.position.floored();
    // Origin = 30 blocks ahead of player, ground level
    const ox = p.x + 30, oy = p.y, oz = p.z;
    log('[LJZ] Origin: ' + ox + ',' + oy + ',' + oz);

    // === PREP: Clear huge area, flatten ===
    bot.chat('/gamerule doDaylightCycle false');
    bot.chat('/time set noon'); await sleep(300);
    // Clear 120x80 area, 150 blocks tall
    for (let yy = oy; yy < oy + 140; yy += 30) {
      await fill(ox-60, yy, oz-20, ox+60, Math.min(yy+29, oy+140), oz+60, 'air');
      await sleep(200);
    }
    await fill(ox-60, oy-1, oz-20, ox+60, oy-1, oz+60, 'smooth_stone');
    await sleep(500);
    log('[LJZ] Area cleared');
    bot.chat('Building Shanghai Lujiazui skyline!');

    // Building positions (spaced apart)
    const SWFC = { x: ox - 30, z: oz + 10 }; // left
    const JM   = { x: ox,      z: oz + 10 }; // center
    const ST   = { x: ox + 30, z: oz + 10 }; // right

    // ========================================
    // 1. JIN MAO TOWER (center) — 88 blocks tall
    //    Art deco, tiered setbacks, dark gray + gold
    // ========================================
    log('[LJZ] Building Jin Mao Tower...');
    bot.chat('Building Jin Mao Tower...');
    const jmH = 88, jmW = 10, jmD = 10;

    // Main body with tiered setbacks (every 8 floors, shrink by 1)
    for (let tier = 0; tier < 8; tier++) {
      const shrink = tier;
      const yStart = oy + tier * 11;
      const yEnd = Math.min(oy + (tier + 1) * 11 - 1, oy + jmH);
      const hw = Math.max(2, jmW/2 - shrink);
      const hd = Math.max(2, jmD/2 - shrink);
      await fill(JM.x-hw, yStart, JM.z-hd, JM.x+hw, yEnd, JM.z+hd, 'gray_concrete');
      await sleep(150);
    }
    // Gold bands at each tier transition
    for (let tier = 1; tier < 8; tier++) {
      const y = oy + tier * 11;
      const hw = Math.max(2, jmW/2 - tier) + 1;
      const hd = Math.max(2, jmD/2 - tier) + 1;
      await fill(JM.x-hw, y, JM.z-hd, JM.x+hw, y, JM.z+hd, 'gold_block');
      await sleep(100);
    }
    // Spire on top
    for (let dy = 0; dy < 15; dy++) {
      await fill(JM.x, oy+jmH+dy, JM.z, JM.x, oy+jmH+dy, JM.z, dy < 10 ? 'light_gray_concrete' : 'gold_block');
    }
    await sleep(200);
    log('[LJZ] Jin Mao done');

    // ========================================
    // 2. SWFC "Bottle Opener" (left) — 100 blocks tall
    //    Dark blue, trapezoidal, rectangular hole at top
    // ========================================
    log('[LJZ] Building SWFC...');
    bot.chat('Building Shanghai World Financial Center...');
    const swfcH = 100;

    // Main body — tapers slightly toward top, use chunked /fill
    for (let yChunk = 0; yChunk < swfcH; yChunk += 10) {
      const yEnd = Math.min(yChunk + 9, swfcH - 1);
      const taper = Math.floor(yChunk / 25);
      const hw = Math.max(2, 6 - taper);
      const hd = 5;
      await fill(SWFC.x-hw, oy+yChunk, SWFC.z-hd, SWFC.x+hw, oy+yEnd, SWFC.z+hd, 'blue_concrete');
      await sleep(150);
    }
    // Rectangular hole at top (the "bottle opener") — y=80-95
    for (let y = 80; y <= 95; y++) {
      const holeW = Math.min(3, Math.abs(y - 87) < 5 ? 3 : 2);
      await fill(SWFC.x-holeW, oy+y, SWFC.z-2, SWFC.x+holeW, oy+y, SWFC.z+2, 'air');
      await sleep(30);
    }
    // Glass edges on the hole
    for (let y = 80; y <= 95; y++) {
      const holeW = 3;
      bot.chat('/setblock '+(SWFC.x-holeW)+' '+(oy+y)+' '+SWFC.z+' light_blue_stained_glass');
      bot.chat('/setblock '+(SWFC.x+holeW)+' '+(oy+y)+' '+SWFC.z+' light_blue_stained_glass');
      if (y % 5 === 0) await sleep(50);
    }
    // Spire
    for (let dy = 0; dy < 8; dy++) {
      await fill(SWFC.x, oy+swfcH+dy, SWFC.z, SWFC.x, oy+swfcH+dy, SWFC.z, 'light_gray_concrete');
    }
    await sleep(200);
    log('[LJZ] SWFC done');

    // ========================================
    // 3. SHANGHAI TOWER (right) — 128 blocks tall
    //    Twisted glass, tallest, rounded corners
    // ========================================
    log('[LJZ] Building Shanghai Tower...');
    bot.chat('Building Shanghai Tower...');
    const stH = 128;

    // Main body — slightly twisted cylinder illusion with glass
    // Use /fill for each ring layer (much less commands than individual setblocks)
    for (let y = 0; y < stH; y++) {
      const r = Math.max(3, 7 - Math.floor(y / 25));
      const mat = (y % 3 === 0) ? 'light_blue_stained_glass' : 'cyan_concrete';
      // Fill a square then carve corners — 2 commands per layer instead of ~50
      await fill(ST.x-r, oy+y, ST.z-r, ST.x+r, oy+y, ST.z+r, mat);
      // Carve corners to make it round
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.sqrt(dx*dx + dz*dz) > r + 0.5) {
          bot.chat('/setblock '+(ST.x+dx)+' '+(oy+y)+' '+(ST.z+dz)+' air');
        }
      }
      if (y % 5 === 0) await sleep(150); // pace more aggressively
    }
    // Crown — glowing top
    for (let dy = 0; dy < 5; dy++) {
      await fill(ST.x-2, oy+stH+dy, ST.z-2, ST.x+2, oy+stH+dy, ST.z+2, 'sea_lantern');
      await sleep(50);
    }
    // Spire
    for (let dy = 5; dy < 20; dy++) {
      await fill(ST.x, oy+stH+dy, ST.z, ST.x, oy+stH+dy, ST.z, 'white_concrete');
    }
    await sleep(200);
    log('[LJZ] Shanghai Tower done');

    // ========================================
    // 4. DETAILS — human-like block placement
    // ========================================
    log('[LJZ] Adding details...');
    bot.chat('Adding architectural details...');

    const details = [];

    // Jin Mao entrance pillars
    for (let dx of [-4, -2, 2, 4]) {
      for (let dy = 0; dy < 6; dy++) {
        details.push({ pos: vec3(JM.x+dx, oy+dy, JM.z-6), mat: 'dark_oak_planks' });
      }
    }
    // Jin Mao gold crown ring
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
      if (Math.abs(dx) === 3 || Math.abs(dz) === 3)
        details.push({ pos: vec3(JM.x+dx, oy+jmH, JM.z+dz), mat: 'gold_block' });
    }

    // SWFC observation deck glass (around the hole)
    for (let dx = -4; dx <= 4; dx++) {
      details.push({ pos: vec3(SWFC.x+dx, oy+95, SWFC.z-3), mat: 'light_blue_stained_glass' });
      details.push({ pos: vec3(SWFC.x+dx, oy+95, SWFC.z+3), mat: 'light_blue_stained_glass' });
    }

    // Shanghai Tower lobby — glass atrium
    for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) {
      if (Math.abs(dx) >= 4 || Math.abs(dz) >= 4)
        details.push({ pos: vec3(ST.x+dx, oy+1, ST.z+dz), mat: 'light_blue_stained_glass' });
    }

    // Ground plaza — between buildings
    for (let dx = -55; dx <= 55; dx++) for (let dz = -15; dz <= 5; dz++) {
      if ((dx + dz) % 4 === 0)
        details.push({ pos: vec3(ox+dx, oy-1, oz+dz), mat: 'white_concrete' });
    }

    // Streetlights
    for (let dx = -50; dx <= 50; dx += 10) {
      for (let dy = 0; dy < 4; dy++) {
        details.push({ pos: vec3(ox+dx, oy+dy, oz-5), mat: dy < 3 ? 'dark_oak_fence' : 'sea_lantern' });
      }
    }

    log('[LJZ] ' + details.length + ' detail blocks');

    let placed = 0, failed = 0;
    for (const d of details) {
      try {
        const ok = await placeHuman(d.pos, d.mat, mcData);
        if (ok) placed++; else failed++;
      } catch(e) { failed++; }
      if (placed % 50 === 0 && placed > 0) {
        log('  details [' + placed + '/' + details.length + ']');
        bot.chat('Details: ' + placed + '/' + details.length);
      }
      await sleep(30);
    }

    log('[LJZ] DONE! Details: placed=' + placed + ' failed=' + failed);
    bot.chat('Shanghai Lujiazui skyline COMPLETE!');

    // TP player to view
    bot.chat('/tp alphasuperduper ' + (ox) + ' ' + (oy+60) + ' ' + (oz-40) + ' 0 10');
    await sleep(2000);
    bot.quit();
  } catch(e) { log('FATAL: ' + e.message + '\n' + e.stack); bot.quit(); }
});
bot.on('error', e => log('Err: ' + e.message));
bot.on('kicked', r => { log('Kicked: ' + JSON.stringify(r)); process.exit(1); });
bot.on('end', () => { log('Done'); process.exit(0); });
