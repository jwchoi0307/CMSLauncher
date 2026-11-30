/**
 * Adds our server to the game's multiplayer list (servers.dat, uncompressed NBT).
 * Entries the player added are copied byte for byte. If the file can't be understood it is left alone.
 */
const fs = require('fs');
const path = require('path');

const STATE_FILE = '.season-server.json';
const TAG = { END: 0, STRING: 8, LIST: 9, COMPOUND: 10 };

class Reader {
    constructor(buf) { this.buf = buf; this.pos = 0; }
    take(n) {
        if (n < 0 || this.pos + n > this.buf.length) throw new Error('unexpected end of NBT');
        this.pos += n;
        return this.pos - n;
    }
    u8() { return this.buf.readUInt8(this.take(1)); }
    i32() { return this.buf.readInt32BE(this.take(4)); }
    str() { const n = this.buf.readUInt16BE(this.take(2)); const at = this.take(n); return this.buf.toString('utf8', at, at + n); }
    skip(type, depth = 0) {
        if (depth > 32) throw new Error('NBT too deep');
        const fixed = { 1: 1, 2: 2, 3: 4, 4: 8, 5: 4, 6: 8 }[type];
        if (fixed) this.take(fixed);
        else if (type === 7) this.take(this.i32());
        else if (type === TAG.STRING) this.str();
        else if (type === TAG.LIST) {
            const t = this.u8(), n = this.i32();
            if (n > 0 && t === TAG.END) throw new Error('bad NBT list');
            for (let i = 0; i < n; i++) this.skip(t, depth + 1);
        } else if (type === TAG.COMPOUND) {
            for (let t = this.u8(); t !== TAG.END; t = this.u8()) { this.str(); this.skip(t, depth + 1); }
        } else if (type === 11) this.take(this.i32() * 4);
        else if (type === 12) this.take(this.i32() * 8);
        else throw new Error(`bad NBT tag ${type}`);
    }
}

// → { before, after: bytes around the "servers" list, entries: [{ ip, raw }] }
function parse(buf) {
    const r = new Reader(buf);
    if (r.u8() !== TAG.COMPOUND) throw new Error('not a servers.dat');
    r.str();
    const bodyStart = r.pos;
    for (let tagStart = r.pos, t = r.u8(); t !== TAG.END; tagStart = r.pos, t = r.u8()) {
        const name = r.str();
        if (t !== TAG.LIST || name !== 'servers') { r.skip(t); continue; }
        const type = r.u8(), count = r.i32();
        if (count > 0 && type !== TAG.COMPOUND) throw new Error('unexpected servers list');
        const entries = [];
        for (let i = 0; i < count; i++) {
            const start = r.pos;
            let ip = '';
            for (let c = r.u8(); c !== TAG.END; c = r.u8()) {
                const key = r.str();
                if (c === TAG.STRING && key === 'ip') ip = r.str(); else r.skip(c);
            }
            entries.push({ ip, raw: buf.subarray(start, r.pos) });
        }
        return { before: buf.subarray(0, tagStart), after: buf.subarray(r.pos), entries };
    }
    return { before: buf.subarray(0, bodyStart), after: buf.subarray(bodyStart), entries: [] };
}

function str(s) {
    const b = Buffer.from(s, 'utf8');
    const n = Buffer.alloc(2);
    n.writeUInt16BE(b.length);
    return Buffer.concat([n, b]);
}
const stringTag = (key, value) => Buffer.concat([Buffer.from([TAG.STRING]), str(key), str(value)]);

function build({ before, after, entries }) {
    const count = Buffer.alloc(4);
    count.writeInt32BE(entries.length);
    return Buffer.concat([before, Buffer.from([TAG.LIST]), str('servers'), Buffer.from([TAG.COMPOUND]), count, ...entries.map(e => e.raw), after]);
}

const EMPTY = Buffer.from([TAG.COMPOUND, 0, 0, TAG.END]);
const normalize = (ip) => String(ip || '').trim().toLowerCase().replace(/:25565$/, '');

/**
 * @param {string} instDir  <gamePath>/instances/<name>
 * @param {{ name: string, ip: string, port?: number }} server
 * @returns {'added'|'updated'|'unchanged'}
 */
function ensureServer(instDir, server) {
    const address = Number(server.port || 25565) === 25565 ? server.ip : `${server.ip}:${server.port}`;
    const file = path.join(instDir, 'servers.dat');
    const stateFile = path.join(instDir, STATE_FILE);
    fs.mkdirSync(instDir, { recursive: true });

    let previous = null;
    try { previous = JSON.parse(fs.readFileSync(stateFile, 'utf8')).ip; } catch { }

    const data = parse(fs.existsSync(file) ? fs.readFileSync(file) : EMPTY);
    const saveState = () => { if (previous !== address) fs.writeFileSync(stateFile, JSON.stringify({ ip: address })); };
    if (data.entries.some(e => normalize(e.ip) === normalize(address))) { saveState(); return 'unchanged'; }

    const entry = { ip: address, raw: Buffer.concat([stringTag('name', server.name), stringTag('ip', address), Buffer.from([TAG.END])]) };
    // the admin moved the server: replace the entry we added before instead of leaving a dead one
    const old = previous ? data.entries.findIndex(e => normalize(e.ip) === normalize(previous)) : -1;
    if (old >= 0) data.entries[old] = entry; else data.entries.unshift(entry);

    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, build(data));
    fs.renameSync(tmp, file);
    saveState();
    return old >= 0 ? 'updated' : 'added';
}

module.exports = { ensureServer, parse, STATE_FILE };
