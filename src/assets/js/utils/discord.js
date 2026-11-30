/**
 * Discord "Playing ..." status over Discord's local IPC pipe. Does nothing when Discord isn't running.
 */
const net = require('net');
const path = require('path');
const crypto = require('crypto');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const RETRY_MS = 30000;

function pipePath(i) {
    if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
    const { XDG_RUNTIME_DIR, TMPDIR, TMP, TEMP } = process.env;
    return path.join(XDG_RUNTIME_DIR || TMPDIR || TMP || TEMP || '/tmp', `discord-ipc-${i}`);
}

class DiscordStatus {
    constructor(clientId, pipe = pipePath) {
        this.clientId = clientId;
        this.pipe = pipe;
        this.activity = null;
        this.enabled = false;
        this.socket = null;
        this.ready = false;
    }

    static validId(id) { return /^\d{17,20}$/.test(String(id || '')); }

    setEnabled(on) {
        if (on === this.enabled) return;
        this.enabled = on;
        if (on) this.connect(); else this.disconnect();
    }

    set(activity) {
        this.activity = activity;
        this.push();
    }

    connect(i = 0) {
        if (!this.enabled || this.socket) return;
        clearTimeout(this.timer);
        if (i > 9) { this.retry(); return; }
        const socket = net.connect(this.pipe(i));
        this.socket = socket;
        let opened = false, data = Buffer.alloc(0);
        socket.on('connect', () => { opened = true; this.write(OP.HANDSHAKE, { v: 1, client_id: String(this.clientId) }); });
        socket.on('data', chunk => {
            data = Buffer.concat([data, chunk]);
            while (data.length >= 8) {
                const op = data.readInt32LE(0), len = data.readInt32LE(4);
                if (len < 0 || len > 1 << 20) return socket.destroy();
                if (data.length < 8 + len) return;
                let msg = {};
                try { msg = JSON.parse(data.toString('utf8', 8, 8 + len)); } catch { }
                data = data.subarray(8 + len);
                if (op === OP.PING) this.write(OP.PONG, msg);
                else if (op === OP.CLOSE) { console.warn('discord:', msg.message); socket.destroy(); }
                else if (msg.evt === 'READY') { this.ready = true; this.push(); }
                else if (msg.evt === 'ERROR') console.warn('discord:', msg.data?.message);
            }
        });
        socket.on('error', () => { });
        socket.on('close', () => {
            if (this.socket !== socket) return;
            this.socket = null;
            this.ready = false;
            if (opened) this.retry(); else this.connect(i + 1);
        });
    }

    retry() {
        clearTimeout(this.timer);
        if (this.enabled) this.timer = setTimeout(() => this.connect(), RETRY_MS);
    }

    disconnect() {
        clearTimeout(this.timer);
        const socket = this.socket;
        this.socket = null;
        this.ready = false;
        socket?.destroy(); // Discord clears the status when the connection closes
    }

    push() {
        if (!this.ready || !this.activity) return;
        this.write(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: this.activity }, nonce: crypto.randomUUID() });
    }

    write(op, obj) {
        if (!this.socket) return;
        const body = Buffer.from(JSON.stringify(obj));
        const head = Buffer.alloc(8);
        head.writeInt32LE(op, 0);
        head.writeInt32LE(body.length, 4);
        this.socket.write(Buffer.concat([head, body]));
    }
}

module.exports = { DiscordStatus };
