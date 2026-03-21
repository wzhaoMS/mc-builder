/**
 * Puppeteer Bot — takes over YOUR character and builds as you.
 *
 * How it works:
 *   1. You disconnect from the LAN world (press Esc → Save & Quit)
 *   2. You re-open the world with LAN enabled
 *   3. Run this script with your username — it logs in AS you
 *   4. Your character walks, looks, places blocks — all as YOU
 *   5. Bot disconnects when done — you reconnect and see the result
 *
 * This works because LAN worlds use offline auth — username is the only
 * identity. The bot sends the same network packets your client would:
 *   - Position packets (walking)
 *   - Look packets (turning head)
 *   - Block placement packets (right-clicking)
 *
 * Usage:
 *   node puppet-build.js <port> [username] [x] [y] [z]
 *
 *   port     — LAN world port (shown in chat when you open to LAN)
 *   username — your MC username (default: alphasuperduper)
 *   x y z    — optional build center (default: wherever you were standing)
 *
 * Example:
 *   node puppet-build.js 34485
 *   node puppet-build.js 34485 alphasuperduper -10 -61 -43
 */

const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { GoalNear } = goals;
const vec3 = require('vec3');

const PORT = parseInt(process.argv[2]) || 25565;
const USERNAME = process.argv[3] || 'alphasuperduper';
const BUILD_X = process.argv[4] ? parseInt(process.argv[4]) : null;
const BUILD_Y = process.argv[5] ? parseInt(process.argv[5]) : null;
const BUILD_Z = process.argv[6] ? parseInt(process.argv[6]) : null;
const HOST = 'localhost';

console.log(`[puppet] Connecting as "${USERNAME}" to ${HOST}:${PORT}…`);
console.log('[puppet] This IS your character — same walk, look, place packets.\n');

const bot = mineflayer.createBot({
  host: HOST,
  port: PORT,
  username: USERNAME,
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

function findRefBlock(targetPos) {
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

async function walkNear(pos, reach = 4) {
  const dist = bot.entity.position.distanceTo(pos);
  if (dist <= reach) return;
  await bot.pathfinder.goto(new GoalNear(pos.x, pos.y, pos.z, reach - 1));
  await sleep(150);
}

async function equipBlock() {
  const item = bot.inventory.items().find((i) => i.name === 'stone_bricks');
  if (item) {
    await bot.equip(item, 'hand');
  }
}

// ── main ─────────────────────────────────────────────────────────────────

let started = false;

bot.on('login', () => console.log('[puppet] Logged in as', USERNAME));

bot.on('spawn', async () => {
  if (started) return;
  started = true;

  const spawnPos = bot.entity.position;
  console.log(`[puppet] Your character spawned at ${spawnPos}`);
  console.log('[puppet] Waiting for chunks to load…');
  await sleep(3000);

  const mcData = require('minecraft-data')(bot.version);
  const movements = new Movements(bot, mcData);
  movements.allowFreeMotion = true;
  bot.pathfinder.setMovements(movements);

  // ── Check game mode ──
  console.log(`[puppet] Game mode: ${bot.game.gameMode}`);
  if (bot.game.gameMode !== 'creative') {
    console.log('[puppet] Switching to creative…');
    bot.chat('/gamemode creative');
    await sleep(2000);
    if (bot.game.gameMode !== 'creative') {
      console.log('[puppet] Could not get creative mode. Make sure cheats are enabled.');
      console.log('[puppet] Continuing anyway — placement may fail without blocks.');
    }
  }
  console.log('[puppet] Creative mode ✓');

  // ── Get blocks via creative inventory ──
  const stoneBricksItem = mcData.itemsByName['stone_bricks'];
  if (!stoneBricksItem) {
    console.log('[puppet] stone_bricks not found — aborting');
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
  console.log('[puppet] Equipped stone_bricks ✓');

  // ── Determine build center ──
  let center;
  if (BUILD_X !== null && BUILD_Y !== null && BUILD_Z !== null) {
    center = vec3(BUILD_X, BUILD_Y, BUILD_Z);
    console.log(`[puppet] Using specified center: ${center}`);
  } else {
    center = spawnPos.floored();
    console.log(`[puppet] Building at your position: ${center}`);
  }

  console.log(`\n[puppet] ═══ BUILDING WELL at ${center} ═══`);
  console.log('[puppet] Your character is now walking and placing blocks.\n');

  // ── Define structure: 5×5 perimeter, 3 blocks tall ──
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
  console.log(`[puppet] ${blocks.length} blocks to place`);

  // ── Place each block ──
  let placed = 0;
  let skipped = 0;
  let failed = 0;

  for (const off of blocks) {
    const target = center.offset(off.x, off.y, off.z);

    const existing = bot.blockAt(target);
    if (existing && !isAir(existing)) {
      skipped++;
      continue;
    }

    const ref = findRefBlock(target);
    if (!ref) {
      console.log(`  [SKIP] no adjacent block at ${target}`);
      failed++;
      continue;
    }

    try {
      // Walk into reach
      await walkNear(target);

      // Equip + refill
      await equipBlock();
      const held = bot.inventory.items().find((i) => i.name === 'stone_bricks');
      if (!held || held.count < 5) {
        await bot.creative.setInventorySlot(
          36,
          new PrismarineItem(stoneBricksItem.id, 64)
        );
        await sleep(200);
        await equipBlock();
      }

      // Look at the face
      const faceNormal = target.minus(ref.block.position);
      const clickPt = ref.block.position
        .offset(0.5, 0.5, 0.5)
        .plus(vec3(faceNormal.x * 0.5, faceNormal.y * 0.5, faceNormal.z * 0.5));
      await bot.lookAt(clickPt);
      await sleep(60);

      // Place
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

  console.log(`\n[puppet] ═══ DONE ═══`);
  console.log(
    `[puppet] placed=${placed}  skipped=${skipped}  failed=${failed}  total=${blocks.length}`
  );
  console.log(`[puppet] Disconnecting — rejoin to see the result!`);
  bot.quit();
});

bot.on('error', (err) => console.log('[puppet] Error:', err.message));
bot.on('kicked', (reason) => {
  console.log('[puppet] Kicked:', JSON.stringify(reason));
  process.exit(1);
});
bot.on('end', () => {
  console.log('[puppet] Disconnected');
  process.exit(0);
});
