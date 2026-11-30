/**
 * Season file sync rules (shared by the launcher UI and test-launch.js).
 *
 * minecraft-java-core re-downloads every listed file whose hash differs, on every launch.
 * That is right for mod jars, but wrong for config-like files: mods rewrite their own configs
 * at runtime (some even mark them hidden, and Windows then refuses the overwrite with EPERM),
 * and players change settings. So for everything outside mods/:
 *   - if the server's hash is the same one we delivered last time → leave the local file alone
 *   - if the server's hash changed (admin pushed an update) → delete the local copy so it is
 *     re-downloaded cleanly (deleting also gets past the hidden/read-only attributes)
 * The delivered hashes are kept in <instance>/.season-files.json.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATE_FILE = '.season-files.json';
const ALWAYS_ENFORCED = (p) => p.startsWith('mods/');

function sha1File(p) {
    return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
}

/**
 * @param {string} instDir   <gamePath>/instances/<name>
 * @param {Array<{path:string, hash:string}>} remoteFiles  the season's files.json
 * @returns {{ ignored: string[], commit: () => void, updated: number }}
 */
function prepare(instDir, remoteFiles) {
    const statePath = path.join(instDir, STATE_FILE);
    let prev = {};
    try { prev = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { }

    const ignored = [];
    let updated = 0;
    for (const f of remoteFiles) {
        if (ALWAYS_ENFORCED(f.path)) continue;
        const local = path.join(instDir, f.path);
        if (!fs.existsSync(local)) continue;
        if (prev[f.path] === f.hash) { ignored.push(f.path); continue; }
        // first sync, or the admin changed this file: replace it only if it actually differs
        let same = false;
        try { same = sha1File(local) === f.hash; } catch { }
        if (same) continue;
        try { fs.chmodSync(local, 0o666); fs.unlinkSync(local); updated++; } catch (e) { console.warn(`could not replace ${f.path}: ${e.message}`); }
    }

    const commit = () => {
        const next = Object.fromEntries(remoteFiles.map(f => [f.path, f.hash]));
        try { fs.mkdirSync(instDir, { recursive: true }); fs.writeFileSync(statePath, JSON.stringify(next)); } catch (e) { console.warn(`could not save ${STATE_FILE}: ${e.message}`); }
    };
    return { ignored, commit, updated };
}

module.exports = { prepare, STATE_FILE };
