const mineflayer = require("mineflayer");
const vec3 = require("vec3");
const fs = require("fs");
const bot = mineflayer.createBot({host:"localhost",port:25566,username:"Checker",auth:"offline",version:"1.21.11"});
let done = false;
bot.on("spawn", async () => {
  if (done) return; done = true;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await sleep(2000);
  const out = [];

  // Find player
  const host = Object.values(bot.players).find(p => p.username !== bot.username && p.entity);
  if (host) out.push("Player: " + host.username + " at " + host.entity.position);
  else out.push("No player entity found");

  // TP to player
  if (host) {
    bot.chat("/tp Checker " + Math.floor(host.entity.position.x) + " " + Math.floor(host.entity.position.y) + " " + Math.floor(host.entity.position.z));
    await sleep(3000);
  }
  out.push("Checker at: " + bot.entity.position);

  // Place ONE test block right at player
  const px = Math.floor(bot.entity.position.x) + 2;
  const py = Math.floor(bot.entity.position.y);
  const pz = Math.floor(bot.entity.position.z);
  bot.chat("/setblock " + px + " " + py + " " + pz + " red_concrete");
  await sleep(1000);

  // Verify
  const test = bot.blockAt(vec3(px, py, pz));
  out.push("TEST /setblock " + px + " " + py + " " + pz + ": " + (test ? test.name : "null"));

  // Check 747 area
  const checks = [[256,-58,760],[256,-58,770],[256,-62,753],[256,-59,775]];
  for (const [x,y,z] of checks) {
    const b = bot.blockAt(vec3(x,y,z));
    out.push("747 check " + x + "," + y + "," + z + ": " + (b ? b.name : "null"));
  }

  fs.writeFileSync("/tmp/block_check_result.txt", out.join("\n") + "\n");
  out.forEach(l => console.log(l));
  bot.quit();
});
bot.on("end", () => process.exit(0));
bot.on("error", e => { fs.writeFileSync("/tmp/block_check_result.txt", "ERROR: " + e.message); process.exit(1); });
