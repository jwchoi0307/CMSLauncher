// Dev test: download + launch a season exactly like the launcher does, with an offline test account.
//   node test-launch.js [seasonId]
// Stops the game ~60s after it starts printing output. Data goes to ./test-data (not the real launcher folder).
const { Launch, Mojang } = require('minecraft-java-core');
const path = require('path');

(async () => {
    const id = process.argv[2] || 'season2';
    const instances = await (await fetch('http://localhost:8080/launcher/instances.json')).json();
    const opt = instances[id];
    if (!opt) throw new Error(`no instance ${id}`);
    const seasonSync = require('./src/assets/js/utils/seasonSync.js');
    const sync = seasonSync.prepare(path.join(__dirname, 'test-data', 'instances', opt.name), await (await fetch(opt.url)).json());
    console.log(`season sync: keep ${sync.ignored.length} unchanged config files, replace ${sync.updated}`);
    const launch = new Launch();
    let started = false, lastPct = -1;
    launch.on('progress', (p, s) => { const pct = Math.floor(p / s * 100); if (pct % 10 === 0 && pct !== lastPct) { lastPct = pct; console.log(`download ${pct}%`); } });
    launch.on('patch', (l) => { if (/error|exception/i.test(l)) process.stdout.write(`[patch] ${l}`); });
    launch.on('error', (e) => { console.error('ERROR', e); process.exit(1); });
    launch.on('data', (line) => { require('fs').appendFileSync('test-data/game-out.log', line);
        if (/ModLauncher|NeoForge|Loading \d+ mods|jei|appleskin|luckperms|Setting user|Backend library|ERROR|Exception/i.test(line)) process.stdout.write(`[game] ${line}`);
        if (!started) { started = true; sync.commit(); setTimeout(() => { console.log('--- test window reached, stopping game'); process.exit(0); }, Number(process.env.TEST_HOLD_MS || 75000)); }
    });
    launch.on('close', (c) => { console.log('game closed', c); process.exit(0); });
    launch.Launch({
        url: opt.url,
        authenticator: await Mojang.login('TestPlayer'),
        path: path.join(__dirname, 'test-data'),
        instance: opt.name,
        version: opt.loader.minecraft_version,
        detached: false,
        downloadFileMultiple: 8,
        loader: { type: opt.loader.loader_type, build: opt.loader.loader_version, enable: true },
        verify: opt.verify,
        ignored: [...opt.ignored, seasonSync.STATE_FILE, ...sync.ignored],
        memory: { min: '2G', max: process.env.TEST_RAM || '4G' },
        JVM_ARGS: [`-Dlog4j.configurationFile=${require('url').pathToFileURL(path.join(__dirname, 'test-data', 'assets', 'log_configs', 'client-1.12.xml')).href}`]
    });
})().catch(e => { console.error(e); process.exit(1); });
