/**
 * @author Luuxis
 * Luuxis License v1.0 (voir fichier LICENSE pour les détails en FR/EN)
 */

const { ipcRenderer, shell } = require('electron');
const pkg = require('../package.json');
const os = require('os');
import { config, database } from './utils.js';
const nodeFetch = require("node-fetch");


class Splash {
    constructor() {
        this.splash = document.querySelector(".splash");
        this.splashMessage = document.querySelector(".splash-message");
        this.message = document.querySelector(".message");
        this.progress = document.querySelector(".progress");
        document.addEventListener('DOMContentLoaded', async () => {
            let databaseLauncher = new database();
            let configClient = await databaseLauncher.readData('configClient');
            let theme = configClient?.launcher_config?.theme || "auto"
            let isDarkTheme = await ipcRenderer.invoke('is-dark-theme', theme).then(res => res)
            document.body.className = isDarkTheme ? 'dark global' : 'light global';
            if (process.platform == 'win32') ipcRenderer.send('update-window-progress-load')
            this.startAnimation()
        });
    }

    async startAnimation() {
        document.querySelector("#splash").style.display = "block";
        await sleep(50);
        this.splash.classList.add("opacity");
        this.splashMessage.classList.add("opacity");
        this.message.classList.add("opacity");
        await sleep(400);
        this.checkUpdate();
    }

    async checkUpdate() {
        this.setStatus(`업데이트 확인 중...`);

        // 업데이트 서버에 문제가 있어도 게임은 할 수 있어야 하므로, 실패하면 그냥 런처를 켭니다.
        let done = false;
        const proceed = (reason) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            console.warn('update skipped:', reason);
            this.maintenanceCheck();
        }
        const timer = setTimeout(() => proceed('timeout'), 15000);

        ipcRenderer.on('updateAvailable', () => {
            if (done) return;
            clearTimeout(timer);
            this.setStatus(`업데이트가 있습니다`);
            if (os.platform() == 'win32') {
                this.toggleProgress();
                ipcRenderer.send('start-update');
            }
            else return this.dowloadUpdate();
        })

        ipcRenderer.on('error', (event, err) => {
            proceed(err?.message || 'error');
        })

        ipcRenderer.on('download-progress', (event, progress) => {
            ipcRenderer.send('update-window-progress', { progress: progress.transferred, size: progress.total })
            this.setProgress(progress.transferred, progress.total);
        })

        ipcRenderer.on('update-not-available', () => {
            proceed('up to date');
        })

        ipcRenderer.invoke('update-app').catch(err => proceed(err.message));
    }

    // 서명 없이는 Mac/Linux 에서 자동 설치가 안 되므로 새 설치 파일을 받게 합니다. 건너뛰어도 런처는 켜집니다.
    dowloadUpdate() {
        const [, owner, repo] = pkg.repository.url.match(/github\.com\/([^/]+)\/([^/.]+)/) || [];
        const file = os.platform() == 'darwin' ? 'CMS-Launcher-mac-universal.dmg' : null;
        const url = file ? `https://github.com/${owner}/${repo}/releases/latest/download/${file}` : `https://github.com/${owner}/${repo}/releases/latest`;

        this.setStatus(`새 버전이 있습니다<div class="download-update">다운로드</div><div class="skip-update">나중에</div>`);
        document.querySelector(".download-update").addEventListener("click", () => {
            shell.openExternal(url);
            this.shutdown("받은 파일로 설치해 주세요.");
        });
        document.querySelector(".skip-update").addEventListener("click", () => this.maintenanceCheck());
    }

    async maintenanceCheck() {
        config.GetConfig().then(res => {
            if (res.maintenance) return this.shutdown(res.maintenance_message);
            this.startLauncher();
        }).catch(e => {
            console.error(e);
            return this.shutdown("배포 서버에 연결할 수 없습니다.<br>인터넷 연결을 확인하고 다시 시도하세요.");
        })
    }

    startLauncher() {
        this.setStatus(`런처 시작 중`);
        ipcRenderer.send('main-window-open');
        ipcRenderer.send('update-window-close');
    }

    shutdown(text) {
        this.setStatus(`${text}<br>5초 후 종료`);
        let i = 4;
        setInterval(() => {
            this.setStatus(`${text}<br>${i--}초 후 종료`);
            if (i < 0) ipcRenderer.send('update-window-close');
        }, 1000);
    }

    setStatus(text) {
        this.message.innerHTML = text;
    }

    toggleProgress() {
        if (this.progress.classList.toggle("show")) this.setProgress(0, 1);
    }

    setProgress(value, max) {
        this.progress.value = value;
        this.progress.max = max;
    }
}

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && e.keyCode == 73 || e.keyCode == 123) {
        ipcRenderer.send("update-window-dev-tools");
    }
})
new Splash();