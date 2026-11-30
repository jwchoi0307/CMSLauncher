/**
 * @author Luuxis
 * Luuxis License v1.0 (voir fichier LICENSE pour les détails en FR/EN)
 */

const { ipcRenderer } = require('electron')
const { Status } = require('minecraft-java-core')
const fs = require('fs');
const pkg = require('../package.json');

import config from './utils/config.js';
import database from './utils/database.js';
import logger from './utils/logger.js';
import popup from './utils/popup.js';
import { skin2D } from './utils/skin.js';
import slider from './utils/slider.js';

async function setBackground(theme) {
    if (typeof theme == 'undefined') {
        let databaseLauncher = new database();
        let configClient = await databaseLauncher.readData('configClient');
        theme = configClient?.launcher_config?.theme || "auto"
        theme = await ipcRenderer.invoke('is-dark-theme', theme).then(res => res)
    }
    document.body.className = theme ? 'dark global' : 'light global';
    startBackgrounds()
}

// assets/images/background/home/ 의 사진을 이름순으로 돌아가며 보여줍니다.
const BACKGROUND_SECONDS = 12
let backgroundsStarted = false
function startBackgrounds() {
    if (backgroundsStarted) return
    backgroundsStarted = true
    const dir = `${__dirname}/assets/images/background/home`
    let files = []
    try { files = fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).sort() } catch { }
    if (!files.length) return

    const layers = [0, 1].map(() => {
        const el = document.createElement('div')
        el.className = 'bg-layer'
        return el
    })
    const shade = document.createElement('div')
    shade.className = 'bg-shade'
    document.body.prepend(...layers, shade)

    let index = 0, front = 0
    const url = (i) => `./assets/images/background/home/${encodeURIComponent(files[i])}`
    layers[0].style.backgroundImage = `url("${url(0)}")`
    layers[0].classList.add('is-visible')
    if (files.length < 2) return

    setInterval(() => {
        if (document.hidden) return
        const next = (index + 1) % files.length
        const img = new Image()
        // 다 읽은 뒤에 바꿔야 검은 화면이 깜빡이지 않음
        img.onload = () => {
            const back = 1 - front
            layers[back].style.backgroundImage = `url("${url(next)}")`
            layers[back].classList.add('is-visible')
            layers[front].classList.remove('is-visible')
            front = back
        }
        img.src = url(next)
        index = next
    }, BACKGROUND_SECONDS * 1000)
}

async function changePanel(id) {
    let panel = document.querySelector(`.${id}`);
    let active = document.querySelector(`.active`)
    if (active) active.classList.toggle("active");
    panel.classList.add("active");
}

async function appdata() {
    return await ipcRenderer.invoke('appData').then(path => path)
}

async function defaultGamePath(launcherConfig) {
    return `${await appdata()}/${process.platform == 'darwin' ? launcherConfig.dataDirectory : `.${launcherConfig.dataDirectory}`}`
}

// 게임 파일(모드, 월드, 자바) 위치. 설정에서 바꿨으면 그 위치
async function gamePath(launcherConfig) {
    let configClient = await new database().readData('configClient');
    return configClient?.launcher_config?.game_path || defaultGamePath(launcherConfig)
}

async function addAccount(data) {
    let skin = false
    if (data?.profile?.skins[0]?.base64) skin = await new skin2D().creatHeadTexture(data.profile.skins[0].base64);
    let div = document.createElement("div");
    div.classList.add("account");
    div.id = data.ID;
    div.innerHTML = `
        <div class="profile-image" ${skin ? 'style="background-image: url(' + skin + ');"' : ''}></div>
        <div class="profile-infos">
            <div class="profile-pseudo">${data.name}</div>
            <div class="profile-uuid">${data.uuid}</div>
        </div>
        <div class="delete-profile" id="${data.ID}">
            <div class="icon-account-delete delete-profile-icon"></div>
        </div>
    `
    return document.querySelector('.accounts-list').appendChild(div);
}

async function accountSelect(data) {
    let account = document.getElementById(`${data.ID}`);
    let activeAccount = document.querySelector('.account-select')

    if (activeAccount) activeAccount.classList.toggle('account-select');
    account.classList.add('account-select');
    let profileName = document.querySelector('.profile-name')
    if (profileName) profileName.textContent = data.name
    if (data?.profile?.skins[0]?.base64) headplayer(data.profile.skins[0].base64);
}

async function headplayer(skinBase64) {
    let skin = await new skin2D().creatHeadTexture(skinBase64);
    document.querySelector(".player-head").style.backgroundImage = `url(${skin})`;
}

// 마인크래프트 클라이언트처럼 기본 포트면 SRV 레코드(_minecraft._tcp.<주소>)를 먼저 확인
async function resolveServer(ip, port) {
    if (Number(port) !== 25565) return { ip, port }
    try {
        let [srv] = await require('dns').promises.resolveSrv(`_minecraft._tcp.${ip}`)
        if (srv) return { ip: srv.name, port: srv.port }
    } catch { }
    return { ip, port }
}

async function setStatus(opt) {
    let nameServerElement = document.querySelector('.server-status-name')
    let statusServerElement = document.querySelector('.server-status-text')
    let playersOnline = document.querySelector('.status-player-count .player-count')

    if (!opt) {
        statusServerElement.classList.add('red')
        statusServerElement.innerHTML = `오프라인`
        document.querySelector('.status-player-count').classList.add('red')
        playersOnline.innerHTML = '0'
        return
    }

    let { ip, port, nameServer } = opt
    nameServerElement.innerHTML = nameServer
    let target = await resolveServer(ip, port);
    let status = new Status(target.ip, target.port);
    let statusServer = await status.getStatus().then(res => res).catch(err => err);

    if (!statusServer.error) {
        statusServerElement.classList.remove('red')
        document.querySelector('.status-player-count').classList.remove('red')
        statusServerElement.innerHTML = `접속 중`
        document.querySelector('.status-player-count .player-max').textContent = ` / ${statusServer.playersMax ?? '-'}`
        playersOnline.innerHTML = statusServer.playersConnect ? statusServer.playersConnect : '0'
    } else {
        statusServerElement.classList.add('red')
        statusServerElement.innerHTML = `오프라인`
        document.querySelector('.status-player-count').classList.add('red')
        playersOnline.innerHTML = '0'
    }
}


export {
    appdata as appdata,
    gamePath as gamePath,
    defaultGamePath as defaultGamePath,
    changePanel as changePanel,
    config as config,
    database as database,
    logger as logger,
    popup as popup,
    setBackground as setBackground,
    skin2D as skin2D,
    addAccount as addAccount,
    accountSelect as accountSelect,
    slider as Slider,
    pkg as pkg,
    setStatus as setStatus
}