/**
 * Moving the game folder (mods, worlds, Java) to another place, e.g. a bigger drive.
 * Files are copied to a temporary folder first and only then renamed into place.
 * The original is never deleted.
 */
const fs = require('fs');
const path = require('path');

const FOLDER_NAME = 'CMSLauncher';
const MARKER = '.cms-copying';

const key = (p) => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
const isInside = (child, parent) => { const rel = path.relative(key(parent), key(child)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
const hasGame = (dir) => fs.existsSync(path.join(dir, 'instances'));

/**
 * Always use our own subfolder: the launcher deletes unknown files inside instances/, so it must
 * never be pointed at a folder that holds the player's other things.
 * @returns {{ target?: string, hasGame?: boolean, same?: boolean, error?: string }}
 */
function plan(chosen, current, launcherDir) {
    const base = path.resolve(chosen);
    const target = path.basename(base).toLowerCase() === FOLDER_NAME.toLowerCase() ? base : path.join(base, FOLDER_NAME);
    if (key(target) === key(current)) return { target, same: true };
    // updates replace the launcher's install folder, which would wipe the worlds
    if (launcherDir && isInside(target, launcherDir)) return { error: '런처가 설치된 폴더 안은 업데이트할 때 지워질 수 있어 쓸 수 없습니다.' };
    if (isInside(target, current) || isInside(current, target)) return { error: '지금 게임 폴더와 겹치는 위치는 쓸 수 없습니다.' };
    if (fs.existsSync(target)) {
        if (!fs.statSync(target).isDirectory()) return { error: `${target} 이름의 파일이 이미 있습니다.` };
        if (hasGame(target)) return { target, hasGame: true };
        if (fs.readdirSync(target).length) return { error: `${target} 폴더에 다른 파일이 있습니다. 다른 위치를 골라 주세요.` };
    }
    const probe = path.join(base, `.cms-write-test-${process.pid}`);
    try { fs.writeFileSync(probe, ''); fs.unlinkSync(probe); } catch { return { error: '이 위치에는 파일을 쓸 수 없습니다. 다른 폴더를 골라 주세요.' }; }
    return { target, hasGame: false };
}

function walk(dir, rel = '', out = { files: [], dirs: [] }) {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = path.join(rel, e.name);
        if (e.isSymbolicLink()) throw new Error(`연결된 폴더가 있어 복사할 수 없습니다: ${r}`);
        if (e.isDirectory()) { out.dirs.push(r); walk(dir, r, out); }
        else if (e.isFile()) out.files.push({ rel: r, size: fs.statSync(path.join(dir, r)).size });
    }
    return out;
}

/** @param {(done: number, total: number) => void} onProgress  bytes */
async function copy(from, target, onProgress = () => { }) {
    const { files, dirs } = walk(from);
    const total = files.reduce((n, f) => n + f.size, 0);
    const parent = path.dirname(target);
    const st = fs.statfsSync(parent);
    if (st.bavail * st.bsize < total * 1.05 + 200e6) throw new Error(`공간이 부족합니다. ${(total / 1e9 + 0.5).toFixed(1)}GB 이상 필요합니다.`);

    const tmp = `${target}.copying`;
    if (fs.existsSync(tmp)) {
        if (!fs.existsSync(path.join(tmp, MARKER))) throw new Error(`${tmp} 폴더가 이미 있습니다.`);
        fs.rmSync(tmp, { recursive: true, force: true }); // left over from our own interrupted copy
    }
    fs.mkdirSync(tmp);
    try {
        fs.writeFileSync(path.join(tmp, MARKER), '');
        for (const d of dirs) fs.mkdirSync(path.join(tmp, d), { recursive: true });
        let done = 0;
        for (const f of files) {
            const dest = path.join(tmp, f.rel);
            await fs.promises.copyFile(path.join(from, f.rel), dest);
            if ((await fs.promises.stat(dest)).size !== f.size) throw new Error(`복사 확인 실패: ${f.rel}`);
            onProgress(done += f.size, total);
        }
        fs.rmSync(path.join(tmp, MARKER));
        if (fs.existsSync(target)) fs.rmdirSync(target); // only succeeds on an empty folder
        fs.renameSync(tmp, target);
    } catch (e) {
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { }
        throw e;
    }
    return { files: files.length, bytes: total };
}

module.exports = { plan, copy, hasGame, FOLDER_NAME };
