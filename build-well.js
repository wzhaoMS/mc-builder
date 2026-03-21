/**
 * First-Person Builder Bot — mimics a human player building a structure.
 *
 * Behavior:
 *   1. Joins the LAN world as a regular player
 *   2. Walks (pathfinder) to the host player
 *   3. For each block: walks into placement range, looks at the target face,
 *      right-clicks to place — exactly like a human would
 *
 * NO slash-commands used at runtime: no /tp, /setblock, /fill, /give.
 * The only commands are the initial /gamemode creative (to get blocks)
 * after the host runs:  /op BuilderBot
 *
 * Usage: node build-well.js <port>
 */

const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { GoalNear } = goals;
const vec3 = require('vec3');

const PORT = process.argv[2] || 25565;
const HOST = 'localhost';

console.log(`[bot] Connecting to ${HOST}:${PORT}…`);

const bot = mineflayer.createBot({
  host: HOST,
  port: parseInt(PORT),
  username: 'BuilderBot',
  auth: 'offline',
  version: '1.21.11',
});

bot.loadPlugin(pathfinder);

// ── helpers ──────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isAir(block) {
  return (
    !block ||
    block.name === 'air' ||
    block.name === 'void_air' ||
    block.name === 'cave_air'
  );
}

/** Find an adjacent solid block we can right-click to place at `targetPos`. */
function findRefBlock(targetPos) {
  // Prioritize: below first (ground), then sides, then above
  const dirs = [
    vec3(0, -1, 0),
    vec3(1, 0, 0),
    vec3(-1, 0, 0),
    vec3(0, 0, 1),
    vec3(0, 0, -1),
    vec3(0, 1, 0),
  ];
  for (const d of dirs) {
    const b = bot.blockAt(targetPos.plus(d));
    if (b && !isAir(b)) return { block: b, faceVec: d.scaled(-1) };
  }
  return null;
}

/** Walk close enough to place at `pos` (within reach). */
async function walkNear(pos, reach = 4) {
  const dist = bot.entity.position.distanceTo(pos);
  if (dist <= reach) return;
  await bot.pathfinder.goto(new GoalNear(pos.x, pos.y, pos.z, reach - 1));
  await sleep(150);
}

/** Equip stone_bricks in main hand. */
async function equipBlock() {
  const item = bot.inventory.items().find((i) => i.name === 'stone_bricks');
  if (item) {
    await bot.equip(item, 'hand');
  }
}

// ── main ─────────────────────────────────────────────────────────────────

let started = false;

bot.on('login', () => console.log('[bot] Logged in'));

bot.on('spawn', async () => {
  if (started) return;
  started = true;

  console.log(`[bot] Spawned at ${bot.entity.position}`);
  await sleep(3000);

  const mcData = require('minecraft-data')(bot.version);
  const movements = new Movements(bot, mcData);
  movements.allowFreeMotion = true;
  bot.pathfinder.setMovements(movements);

  // ── Phase 1: wait for creative mode ──
  console.log('[bot] Waiting for creative mode…');
  bot.chat('Please run: /op BuilderBot');

  for (let i = 0; i < 60; i++) {
    if (bot.game.gameMode === 'creative') break;
    // Once OP'd, try switching ourselves
    bot.chat('/gamemode creative');
    await sleep(2000);
    if (i === 10 || i === 25 || i === 40) {
      bot.chat('Still need OP — please type: /op BuilderBot');
    }
  }
  if (bot.game.gameMode !== 'creative') {
    console.log('[bot] Never got creative mode — aborting.');
    bot.quit();
    return;
  }
  console.log('[bot] Creative mode ✓');

  // ── Phase 2: get blocks via creative inventory (no /give) ──
  const stoneBricksItem = mcData.itemsByName['stone_bricks'];
  if (!stoneBricksItem) {
    console.log('[bot] stone_bricks not found — aborting');
    bot.quit();
    return;
  }
  const PrismarineItem = require('prismarine-item')(bot.version);
  await bot.creative.setInventorySlot(
    36,
    new PrismarineItem(stoneBricksItem.id, 64)
  );
  await sleep(300);
  await equipBlock();
  console.log('[bot] Equipped stone_bricks ✓');

  // ── Phase 3: walk to the host player ──
  let host = null;
  console.log('[bot] Looking for host player…');
  for (let i = 0; i < 30; i++) {
    host = Object.values(bot.players).find(
      (p) => p.username !== bot.username && p.entity
    );
    if (host) break;
    await sleep(1000);
  }

  let center;
  if (host) {
    const hp = host.entity.position;
    console.log(`[bot] Found ${host.username} at ${hp}`);
    try {
      await bot.pathfinder.goto(new GoalNear(hp.x, hp.y, hp.z, 3));
      console.log('[bot] Walked to host ✓');
    } catch (e) {
      console.log(`[bot] Pathfinder couldn't reach host: ${e.message}`);
    }
    // Re-read host position
    host = Object.values(bot.players).find(
      (p) => p.username !== bot.username && p.entity
    );
    center = host ? host.entity.position.floored() : bot.entity.position.floored();
  } else {
    console.log('[bot] Host not visible — building at spawn');
    center = bot.entity.position.floored();
  }

  console.log(`\n[bot] ═══ BUILDING WELL at ${center} ═══\n`);

  // ── Phase 4: define structure ──
  // 5×5 perimeter walls, 3 blocks tall — build bottom-up for stable references
  const blocks = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) === 2 || Math.abs(dz) === 2) {
          blocks.push(vec3(dx, dy, dz));
        }
      }
    }
  }
  console.log(`[bot] ${blocks.length} blocks to place`);

  // ── Phase 5: place each block, human-style ──
  let placed = 0;
  let skipped = 0;
  let failed = 0;

  for (const off of blocks) {
    const target = center.offset(off.x, off.y, off.z);

    // Already solid? skip
    const existing = bot.blockAt(target);
    if (existing && !isAir(existing)) {
      skipped++;
      continue;
    }

    // Find adjacent block to click on
    const ref = findRefBlock(target);
    if (!ref) {
      console.log(`  [SKIP] no adjacent block at ${target}`);
      failed++;
      continue;
    }

    try {
      // 1. Walk into reach
      await walkNear(target);

      // 2. Equip stone bricks
      await equipBlock();
      // Refill if running low
      const held = bot.inventory.items().find((i) => i.name === 'stone_bricks');
      if (!held || held.count < 5) {
        await bot.creative.setInventorySlot(
          36,
          new PrismarineItem(stoneBricksItem.id, 64)
        );
        await sleep(200);
        await equipBlock();
      }

      // 3. Look at the correct face of the reference block
      //    Click point = center of the face that faces toward target
      const faceNormal = target.minus(ref.block.position);
      const clickPt = ref.block.position
        .offset(0.5, 0.5, 0.5)
        .plus(vec3(faceNormal.x * 0.5, faceNormal.y * 0.5, faceNormal.z * 0.5));
      await bot.lookAt(clickPt);
      await sleep(60);

      // 4. Place block (right-click the reference with the correct face vector)
      await bot.placeBlock(ref.block, faceNormal);
      placed++;

      if (placed % 10 === 0) {
        console.log(`  [${placed}/${blocks.length}] placed`);
      }
    } catch (err) {
      console.log(`  [FAIL] ${target}: ${err.message}`);
      failed++;
    }

    await sleep(100);
  }

  // ── summary ──
  console.log(`\n[bot] ═══ DONE ═══`);
  console.log(
    `[bot] placed=${placed}  skipped=${skipped}  failed=${failed}  total=${blocks.length}`
  );
  bot.chat(
    `Done! Placed ${placed} blocks. (${failed} failed, ${skipped} pre-existing)`
  );
});

bot.on('error', (err) => console.log('[bot] Error:', err.message));
bot.on('kicked', (reason) => {
  console.log('[bot] Kicked:', JSON.stringify(reason));
  process.exit(1);
});
bot.on('end', () => {
  console.log('[bot] Disconnected');
  process.exit(0);
});
