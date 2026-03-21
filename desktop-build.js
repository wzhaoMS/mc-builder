/**
 * Desktop-Control Builder — controls YOUR Minecraft client directly.
 *
 * Architecture:
 *   - mineflayer bot joins as "Guide" to READ the world (player pos, blocks)
 *   - xdotool/xte sends keyboard & mouse events to YOUR MC window
 *   - YOUR character walks, looks, and right-clicks to place blocks
 *
 * How it works for each block:
 *   1. Guide bot reads your exact position and yaw/pitch
 *   2. Calculates the mouse delta needed to aim at the target face
 *   3. Moves mouse via xdotool (since rawMouseInput:false)
 *   4. Right-clicks via xte (places block)
 *   5. Guide bot verifies the block was placed
 *
 * Prerequisites:
 *   - MC must be open, in-game, NOT in a menu (no pause screen)
 *   - LAN world open (Esc → Open to LAN → Start)
 *   - Cheats enabled, creative mode
 *   - rawMouseInput:false in options.txt (CRITICAL)
 *   - Stone bricks in hotbar slot 1
 *   - xte and xdotool installed
 *
 * Usage: node desktop-build.js <port>
 */

const mineflayer = require('mineflayer');
const { execSync } = require('child_process');
const vec3 = require('vec3');

const PORT = parseInt(process.argv[2]) || 25565;
const HOST = 'localhost';
const DISPLAY = ':1';

// MC mouse sensitivity math
// options.txt: mouseSensitivity:0.5, rawMouseInput:false
// f = sens * 0.6 + 0.2 = 0.5
// actual = f^3 * 8 = 1.0
// deltaYaw = deltaMouseX * actual * 0.15
// So: deltaMouseX = deltaYaw / 0.15
const MOUSE_SENS = 0.5;
const F = MOUSE_SENS * 0.6 + 0.2;
const ACTUAL_SENS = F * F * F * 8.0;
const DEGREES_PER_PIXEL = ACTUAL_SENS * 0.15;

console.log(`[ctrl] Mouse sensitivity: ${MOUSE_SENS}, degrees/pixel: ${DEGREES_PER_PIXEL.toFixed(4)}`);
console.log(`[ctrl] Connecting guide bot to ${HOST}:${PORT}…\n`);

// ── Desktop control helpers ──────────────────────────────────────────────

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function xte(cmd) {
  execSync(`DISPLAY=${DISPLAY} xte '${cmd}'`, { timeout: 2000 });
}

function xdotool(cmd) {
  execSync(`DISPLAY=${DISPLAY} xdotool ${cmd}`, { timeout: 2000 });
}

/** Move mouse by (dx, dy) pixels relative to current position */
function moveMouse(dx, dy) {
  const idx = Math.round(dx);
  const idy = Math.round(dy);
  if (idx !== 0 || idy !== 0) {
    xdotool(`mousemove_relative -- ${idx} ${idy}`);
  }
}

/** Press and hold a key for `ms` milliseconds */
async function holdKey(key, ms) {
  xte(`keydown ${key}`);
  await sleep(ms);
  xte(`keyup ${key}`);
}

/** Click right mouse button */
function rightClick() {
  xte('mouseclick 3');
}

/** Type a chat command */
async function chatCommand(cmd) {
  xte('key slash');
  await sleep(300);
  // Type the command character by character for reliability
  for (const ch of cmd) {
    if (ch === ' ') {
      xte('key space');
    } else if (ch === '-') {
      xte('key minus');
    } else if (ch === '.') {
      xte('key period');
    } else if (ch === '~') {
      xte('key asciitilde');
    } else {
      xte(`str ${ch}`);
    }
    await sleep(20);
  }
  await sleep(200);
  xte('key Return');
  await sleep(500);
}

function isAir(block) {
  return !block || block.name === 'air' || block.name === 'void_air' || block.name === 'cave_air';
}

// ── Angle math ───────────────────────────────────────────────────────────

/** Calculate yaw (degrees) from position to target. MC yaw: 0=south, 90=west, -90=east */
function calcYaw(from, to) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  // MC yaw: atan2(-dx, dz) converted to degrees, then wrapped
  return -Math.atan2(-dx, dz) * (180 / Math.PI);
}

/** Calculate pitch (degrees) from eye position to target. Negative = up, positive = down */
function calcPitch(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  return -Math.atan2(dy, dist) * (180 / Math.PI);
}

/** Normalize angle to [-180, 180] */
function normalizeAngle(a) {
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

// ── Guide bot ────────────────────────────────────────────────────────────

const bot = mineflayer.createBot({
  host: HOST,
  port: PORT,
  username: 'Guide',
  auth: 'offline',
  version: '1.21.11',
});

let started = false;

bot.on('login', () => console.log('[guide] Logged in'));

bot.on('spawn', async () => {
  if (started) return;
  started = true;

  console.log(`[guide] Spawned at ${bot.entity.position}`);
  await sleep(3000);

  // Find the host player
  let host = null;
  console.log('[guide] Looking for host player…');
  for (let i = 0; i < 30; i++) {
    host = Object.values(bot.players).find(p => p.username !== bot.username && p.entity);
    if (host) break;
    await sleep(1000);
  }

  if (!host) {
    console.log('[guide] No host player found — aborting');
    bot.quit();
    return;
  }

  const playerName = host.username;
  const playerEntity = host.entity;
  console.log(`[guide] Found ${playerName} at ${playerEntity.position}`);
  console.log(`[guide] Player yaw=${(playerEntity.yaw * 180 / Math.PI).toFixed(1)}° pitch=${(playerEntity.pitch * 180 / Math.PI).toFixed(1)}°`);

  // Teleport Guide bot near the player so we can read blocks
  const pp = playerEntity.position;
  bot.chat(`/tp Guide ${Math.floor(pp.x)} ${Math.floor(pp.y)} ${Math.floor(pp.z)}`);
  await sleep(3000);
  console.log(`[guide] Teleported to player area, now at ${bot.entity.position}`);

  // Get build center from player position
  const center = playerEntity.position.floored();
  console.log(`\n[ctrl] ═══ BUILDING WELL at ${center} ═══\n`);

  // Press Escape twice to make sure no menu/chat is open
  xte('key Escape');
  await sleep(300);
  xte('key Escape');
  await sleep(500);

  // Ensure player has stone bricks — give via chat command
  console.log('[ctrl] Giving stone bricks via chat command…');
  await chatCommand('give @s stone_bricks 64');
  await sleep(500);

  // Press Escape to close chat, then select hotbar slot 1
  xte('key Escape');
  await sleep(300);
  xte('key 1');
  await sleep(300);

  // Define structure: 5×5 perimeter, 3 blocks tall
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
  console.log(`[ctrl] ${blocks.length} blocks to place`);

  let placed = 0;
  let failed = 0;

  for (const off of blocks) {
    const target = center.offset(off.x, off.y, off.z);

    // Skip if already solid
    const existing = bot.blockAt(target);
    if (existing && !isAir(existing)) {
      placed++;
      continue;
    }

    // Find reference block (adjacent solid block to click on)
    const dirs = [
      vec3(0, -1, 0), vec3(1, 0, 0), vec3(-1, 0, 0),
      vec3(0, 0, 1), vec3(0, 0, -1), vec3(0, 1, 0),
    ];
    let refBlock = null;
    let faceDir = null;
    for (const d of dirs) {
      const b = bot.blockAt(target.plus(d));
      if (b && !isAir(b)) {
        refBlock = b;
        faceDir = d;
        break;
      }
    }

    if (!refBlock) {
      console.log(`  [SKIP] no ref block at ${target}`);
      failed++;
      continue;
    }

    try {
      // Re-read player state
      const pe = Object.values(bot.players).find(p => p.username === playerName)?.entity;
      if (!pe) {
        console.log('  [SKIP] lost player entity');
        failed++;
        continue;
      }

      const eyePos = pe.position.offset(0, 1.62, 0); // player eye height

      // Target: center of the reference block face toward our target
      const faceCenter = refBlock.position.offset(
        0.5 - faceDir.x * 0.5,
        0.5 - faceDir.y * 0.5,
        0.5 - faceDir.z * 0.5
      );

      // Calculate required yaw and pitch
      const targetYaw = calcYaw(eyePos, faceCenter);
      const targetPitch = calcPitch(eyePos, faceCenter);

      // Current player angles (mineflayer gives radians, we need degrees)
      const currentYaw = -(pe.yaw * 180 / Math.PI);
      const currentPitch = -(pe.pitch * 180 / Math.PI);

      // Delta
      const deltaYaw = normalizeAngle(targetYaw - currentYaw);
      const deltaPitch = targetPitch - currentPitch;

      // Convert to mouse pixels
      const mouseX = deltaYaw / DEGREES_PER_PIXEL;
      const mouseY = deltaPitch / DEGREES_PER_PIXEL;

      // Check distance — if too far, walk closer first
      const dist = eyePos.distanceTo(faceCenter);
      if (dist > 4.5) {
        // Walk toward the block using WASD
        // First, turn to face the target
        moveMouse(mouseX * 0.5, 0); // partial turn toward target
        await sleep(100);
        // Walk forward
        const walkTime = Math.min((dist - 3) / 4.3 * 1000, 2000); // 4.3 blocks/sec
        await holdKey('w', walkTime);
        await sleep(200);
        // Recalculate after walking (skip this block, retry next loop)
        // Actually, let's just skip if too far for now
        console.log(`  [SKIP] too far (${dist.toFixed(1)}m) from ${target}`);
        failed++;
        continue;
      }

      // Move the mouse
      moveMouse(mouseX, mouseY);
      await sleep(150);

      // Right-click to place
      rightClick();
      await sleep(200);

      // Verify placement
      await sleep(300);
      const check = bot.blockAt(target);
      if (check && !isAir(check)) {
        placed++;
        if (placed % 10 === 0) {
          console.log(`  [${placed}/${blocks.length}] placed (verified: ${check.name})`);
        }
      } else {
        // Retry with corrected aim
        console.log(`  [RETRY] block not placed at ${target}, trying again…`);

        // Re-read player angles
        const pe2 = Object.values(bot.players).find(p => p.username === playerName)?.entity;
        if (pe2) {
          const curYaw2 = -(pe2.yaw * 180 / Math.PI);
          const curPitch2 = -(pe2.pitch * 180 / Math.PI);
          const dy2 = normalizeAngle(targetYaw - curYaw2);
          const dp2 = targetPitch - curPitch2;
          moveMouse(dy2 / DEGREES_PER_PIXEL, dp2 / DEGREES_PER_PIXEL);
          await sleep(150);
          rightClick();
          await sleep(400);

          const check2 = bot.blockAt(target);
          if (check2 && !isAir(check2)) {
            placed++;
            console.log(`  [RETRY OK] ${target}: ${check2.name}`);
          } else {
            failed++;
            console.log(`  [FAIL] ${target}: still air after retry`);
          }
        } else {
          failed++;
        }
      }
    } catch (err) {
      console.log(`  [ERR] ${target}: ${err.message}`);
      failed++;
    }

    await sleep(100);
  }

  console.log(`\n[ctrl] ═══ DONE ═══`);
  console.log(`[ctrl] placed=${placed}  failed=${failed}  total=${blocks.length}`);
  bot.quit();
});

bot.on('error', err => console.log('[guide] Error:', err.message));
bot.on('kicked', reason => {
  console.log('[guide] Kicked:', JSON.stringify(reason));
  process.exit(1);
});
bot.on('end', () => {
  console.log('[guide] Disconnected');
  process.exit(0);
});
