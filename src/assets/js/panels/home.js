/**
 * @author Luuxis
 * Luuxis License v1.0 (voir fichier LICENSE pour les détails en FR/EN)
 *
 * Modified for a season-based server launcher: season list, redesigned home screen,
 * Korean UI, links from the remote config.
 */
import { config, database, logger, changePanel, gamePath, setStatus, pkg, popup } from '../utils.js'

const { Launch } = require('minecraft-java-core')
const { shell, ipcRenderer } = require('electron')

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class Home {
    static id = "home";
    async init(config) {
        this.config = config;
        this.db = new database();
        this.views()
        this.news()
        this.socialLinks()
        this.modsPopup()
        this.discordStatus()
        document.addEventListener('ram-changed', e => this.showMeta(e.detail))
        this.instancesSelect()
        document.querySelector('.settings-btn').addEventListener('click', () => changePanel('settings'))
        document.querySelector('.profile-btn').addEventListener('click', () => {
            document.querySelector('#account')?.click()
            changePanel('settings')
        })
        document.querySelector('.folder-btn').addEventListener('click', () => this.openFolder())
    }

    // 왼쪽 메뉴: 공지 / 게임
    views() {
        const buttons = document.querySelectorAll('.rail-btn[data-view]')
        buttons.forEach(btn => btn.addEventListener('click', () => {
            buttons.forEach(b => b.classList.toggle('is-on', b === btn))
            document.querySelectorAll('.home .view').forEach(v => v.classList.toggle('is-shown', v.classList.contains(`view-${btn.dataset.view}`)))
        }))
    }

    newsBlock(title, html, date, author, tag) {
        let block = document.createElement('article');
        block.className = 'news-block';
        const info = [date, author].filter(Boolean).map(escapeHtml).join(' · ')
        block.innerHTML = `
            <div class="news-head"><span class="news-tag" data-tag="${escapeHtml(tag || '공지')}">${escapeHtml(tag || '공지')}</span><span>${info}</span></div>
            <h2 class="news-title">${escapeHtml(title)}</h2>
            <p class="news-text">${html}</p>`
        return block
    }

    // news.json 항목: { title, content, author, publish_date, tag: "공지" | "업데이트" | "점검" }
    async news() {
        let newsElement = document.querySelector('.news-list');
        let news = await config.getNews(this.config).then(res => res).catch(err => false);
        if (!news) {
            newsElement.appendChild(this.newsBlock('공지를 불러올 수 없습니다', '잠시 후 다시 시도해 주세요.'))
        } else if (!news.length) {
            newsElement.appendChild(this.newsBlock('공지가 없습니다', '서버 소식은 여기에 표시됩니다.'))
        } else {
            for (let item of news) {
                const html = escapeHtml(item.content).replace(/\n/g, '<br>')
                newsElement.appendChild(this.newsBlock(item.title, html, this.getdate(item.publish_date), item.author, item.tag))
            }
        }
    }

    // config.json 의 links: [{ "type": "discord" | "github" | "youtube", "url": "https://..." }]
    socialLinks() {
        const list = document.querySelector('.social-list')
        for (const link of this.config.links || []) {
            if (!/^(discord|github|youtube)$/.test(link.type)) continue
            let url
            try { url = new URL(link.url) } catch { continue }
            if (url.protocol !== 'https:') continue
            const block = document.createElement('div')
            block.className = 'social-block'
            block.title = link.type
            block.innerHTML = `<div class="icon-${link.type} icon-social"></div>`
            block.addEventListener('click', () => shell.openExternal(url.href))
            list.appendChild(block)
        }
    }

    canSee(instance, auth) {
        return !instance.whitelistActive || (instance.whitelist || []).includes(auth?.name)
    }

    async gamePath() {
        return gamePath(this.config)
    }

    // config.json 의 discord: { client_id, large_image }. client_id 가 없으면 쓰지 않습니다.
    async discordStatus() {
        const { DiscordStatus } = require(`${__dirname}/assets/js/utils/discord.js`)
        const id = this.config.discord?.client_id
        const available = DiscordStatus.validId(id)
        if (!available) return
        this.discord = new DiscordStatus(id)
        const configClient = await this.db.readData('configClient')
        this.setDiscord(false)
        this.discord.setEnabled(configClient?.launcher_config?.discord !== false)
        document.addEventListener('discord-setting', e => this.discord.setEnabled(e.detail))
    }

    setDiscord(playing) {
        if (!this.discord) return
        const image = this.config.discord.large_image
        const activity = playing && this.current
            ? { details: this.current.title || this.current.name, state: this.seasonLabel(this.current) || '플레이 중', timestamps: { start: Date.now() } }
            : { details: '런처에서 준비 중' }
        if (image) activity.assets = { large_image: image, large_text: 'CMS Launcher' }
        this.discord.set(activity)
    }

    async openFolder() {
        if (!this.current) return
        const dir = require('path').resolve(await this.gamePath(), 'instances', this.current.name)
        require('fs').mkdirSync(dir, { recursive: true })
        shell.openPath(dir)
    }

    modsPopup() {
        const box = document.querySelector('.mods-popup')
        const list = box.querySelector('.mods-list')
        const count = box.querySelector('.mods-count')
        const search = box.querySelector('.mods-search')
        let names = []
        const draw = () => {
            const q = search.value.trim().toLowerCase()
            const found = names.filter(n => n.toLowerCase().includes(q))
            list.innerHTML = found.map(n => `<div>${escapeHtml(n)}</div>`).join('')
            count.textContent = q ? `${found.length} / ${names.length}개` : `${names.length}개`
        }
        const close = () => box.hidden = true
        search.addEventListener('input', draw)
        box.querySelector('.mods-close').addEventListener('click', close)
        box.addEventListener('click', e => { if (e.target === box) close() })
        document.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
        document.querySelector('.mods-btn').addEventListener('click', async () => {
            const instance = this.current
            if (!instance) return
            search.value = ''
            list.textContent = ''
            names = []
            count.textContent = '불러오는 중...'
            box.hidden = false
            try {
                const files = await fetch(instance.url).then(r => r.json())
                names = [...files, ...(instance.manual || [])]
                    .filter(f => /^mods\/[^/]+\.jar$/i.test(f.path))
                    .map(f => f.path.slice(5).replace(/\.jar$/i, ''))
                    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
                draw()
            } catch { count.textContent = '목록을 불러올 수 없습니다' }
        })
    }

    seasonLabel(instance) {
        const no = instance.season ? `Season ${instance.season}` : ''
        return instance.state === 'active' ? no : [no, '지난 시즌'].filter(Boolean).join(' · ')
    }

    packIcon(el, instance) {
        const title = instance.title || instance.name
        el.textContent = instance.icon || title.split(/[^A-Za-z0-9가-힣]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
        el.style.background = /^#[0-9a-f]{6}$/i.test(instance.color || '') ? instance.color : ''
    }

    // 시즌 종료일과 RAM 안내. 설정에서 RAM 을 바꾸면 다시 그립니다.
    async showMeta(ram) {
        if (ram === undefined) ram = (await this.db.readData('configClient'))?.java_config?.java_memory?.max
        const instance = this.current
        if (!instance) return
        const metaEl = document.querySelector('.season-meta')
        metaEl.textContent = instance.endDate ? `시즌 종료 ${instance.endDate}` : ''
        if (instance.minRam && ram < instance.minRam) {
            const el = document.createElement('div')
            el.className = 'season-ram low'
            el.textContent = `권장 RAM ${instance.minRam}GB (현재 할당량은 ${ram}GB입니다) · 설정 → 자바에서 변경`
            metaEl.appendChild(el)
        }
    }

    async showSeason(instance) {
        this.current = instance
        const title = instance.title || instance.name
        for (const q of ['.season-title', '.picker-name', '.play-name']) document.querySelector(q).textContent = title.replace(' - ', ' - ') // 줄이 바뀌어도 '-' 가 줄 앞에 오지 않게
        this.packIcon(document.querySelector('.picker-btn .pack-icon'), instance)
        document.querySelector('.pack-loader').textContent = `NeoForge · ${instance.loader.minecraft_version}`
        document.querySelector('.season-no').textContent = this.seasonLabel(instance)

        await this.showMeta()

        if (instance.status) await setStatus(instance.status)
        else {
            const text = document.querySelector('.server-status-text')
            text.classList.add('red')
            text.textContent = '솔플 전용'
            document.querySelector('.status-player-count').classList.add('red')
        }
    }

    async instancesSelect() {
        let configClient = await this.db.readData('configClient')
        let auth = await this.db.readData('accounts', configClient.account_selected)
        let instancesList = await config.getInstanceList()
        this.instancesList = instancesList
        let visible = instancesList.filter(i => this.canSee(i, auth))

        const playBTN = document.querySelector('.play-instance')
        const picker = document.querySelector('.picker')
        const pickerBTN = document.querySelector('.picker-btn')
        const list = document.querySelector('.instances-List')

        if (!visible.length) {
            document.querySelector('.season-title').textContent = '플레이할 수 있는 시즌이 없습니다'
            playBTN.disabled = true
            picker.style.visibility = 'hidden'
            return
        }

        // 저장된 선택이 없거나 볼 수 없으면 현재 시즌(목록 첫 번째)을 고릅니다.
        if (!visible.find(i => i.name == configClient.instance_select)) {
            configClient.instance_select = visible[0].name
            await this.db.updateData('configClient', configClient)
        }

        const openMenu = (open) => {
            picker.classList.toggle('is-open', open)
            pickerBTN.setAttribute('aria-expanded', String(open))
        }
        picker.classList.toggle('is-single', visible.length === 1)

        pickerBTN.addEventListener('click', () => {
            if (visible.length === 1) return
            list.innerHTML = ''
            for (const instance of visible) {
                const row = document.createElement('button')
                row.type = 'button'
                row.className = 'instance-elements' + (instance === this.current ? ' active-instance' : '')
                row.dataset.name = instance.name
                row.setAttribute('role', 'option')
                row.setAttribute('aria-selected', String(instance === this.current))
                row.innerHTML = `<span class="pack-icon"></span><span class="picker-text"><b>${escapeHtml(instance.title || instance.name)}</b><small>${escapeHtml(this.seasonLabel(instance))}</small></span>`
                this.packIcon(row.querySelector('.pack-icon'), instance)
                list.appendChild(row)
            }
            openMenu(!picker.classList.contains('is-open'))
        })

        list.addEventListener('click', async e => {
            const el = e.target.closest('.instance-elements')
            if (!el) return
            openMenu(false)
            let configClient = await this.db.readData('configClient')
            configClient.instance_select = el.dataset.name
            await this.db.updateData('configClient', configClient)
            await this.showSeason(visible.find(i => i.name == el.dataset.name))
        })

        document.addEventListener('click', e => { if (!picker.contains(e.target)) openMenu(false) })
        playBTN.addEventListener('click', () => this.startGame())

        await this.showSeason(visible.find(i => i.name == configClient.instance_select))
    }

    async startGame() {
        if (document.body.dataset.folderBusy || document.body.dataset.gameBusy) return
        let launch = new Launch()
        let configClient = await this.db.readData('configClient')
        let instance = await config.getInstanceList()
        let authenticator = await this.db.readData('accounts', configClient.account_selected)
        let options = instance.find(i => i.name == configClient.instance_select)

        let playInstanceBTN = document.querySelector('.play-instance')
        let infoStartingBOX = document.querySelector('.info-starting-game')
        let infoStarting = document.querySelector(".info-starting-game-text")
        let progressBar = document.querySelector('.progress-bar')

        const gamePath = await this.gamePath()
        // 외장 드라이브가 빠졌을 때 다른 곳에 새로 받지 않도록 멈춤
        const root = require('path').parse(require('path').resolve(gamePath)).root
        if (!require('fs').existsSync(root)) {
            new popup().openPopup({ title: '게임 저장 위치를 찾을 수 없습니다', content: escapeHtml(`${root} 드라이브를 연결하거나 설정 → 런처에서 저장 위치를 바꿔 주세요.`), color: 'var(--color)', options: true })
            return
        }
        if (!(await this.ensureManualFiles(options, gamePath))) return;

        // config 같은 파일은 서버 쪽 버전이 바뀌었을 때만 교체 (utils/seasonSync.js 설명 참고)
        const seasonSync = require(`${__dirname}/assets/js/utils/seasonSync.js`)
        let sync = { ignored: [], commit: () => { } }
        try {
            const firstOnly = new Set(options.ignored || [])
            const remoteFiles = (await fetch(options.url).then(r => r.json())).filter(f => !firstOnly.has(f.path))
            sync = seasonSync.prepare(require('path').join(gamePath, 'instances', options.name), remoteFiles)
        } catch (e) { console.warn('season sync skipped', e) }

        // 멀티플레이 목록에 우리 서버 추가 (지난 시즌은 status 가 없어 건너뜀)
        const serverList = require(`${__dirname}/assets/js/utils/serverList.js`)
        if (options.status?.ip) {
            try {
                serverList.ensureServer(require('path').join(gamePath, 'instances', options.name), {
                    name: options.status.serverName || options.title || options.name, ip: options.status.ip, port: options.status.port
                })
            } catch (e) { console.warn('server list skipped', e) }
        }

        let opt = {
            url: options.url,
            authenticator: authenticator,
            timeout: 10000,
            path: gamePath,
            instance: options.name,
            version: options.loader.minecraft_version,
            detached: configClient.launcher_config.closeLauncher == "close-all" ? false : true,
            downloadFileMultiple: configClient.launcher_config.download_multi,
            intelEnabledMac: configClient.launcher_config.intelEnabledMac,

            loader: {
                type: options.loader.loader_type,
                build: options.loader.loader_version,
                enable: options.loader.loader_type == 'none' ? false : true
            },

            verify: options.verify,

            ignored: [...options.ignored, seasonSync.STATE_FILE, serverList.STATE_FILE, ...sync.ignored],

            java: {
                path: configClient.java_config.java_path,
            },

            JVM_ARGS: [...(options.jvm_args || []), this.logConfigArg(gamePath, options.loader.minecraft_version)],
            GAME_ARGS: options.game_args ? options.game_args : [],

            screen: {
                width: configClient.game_config.screen_size.width,
                height: configClient.game_config.screen_size.height
            },

            memory: {
                min: `${configClient.java_config.java_memory.min * 1024}M`,
                max: `${configClient.java_config.java_memory.max * 1024}M`
            }
        }

        document.body.dataset.gameBusy = '1'
        launch.Launch(opt);

        playInstanceBTN.style.display = "none"
        infoStartingBOX.style.display = "block"
        progressBar.style.display = "";
        ipcRenderer.send('main-window-progress-load')

        const reset = () => {
            delete document.body.dataset.gameBusy
            this.setDiscord(false)
            if (configClient.launcher_config.closeLauncher == 'close-launcher') ipcRenderer.send("main-window-show");
            ipcRenderer.send('main-window-progress-reset')
            infoStartingBOX.style.display = "none"
            playInstanceBTN.style.display = ""
            infoStarting.innerHTML = `파일 확인 중`
            new logger(pkg.name, '#7289da');
        }

        launch.on('extract', extract => {
            ipcRenderer.send('main-window-progress-load')
            console.log(extract);
        });

        launch.on('progress', (progress, size) => {
            infoStarting.innerHTML = `다운로드 중 ${((progress / size) * 100).toFixed(0)}%`
            ipcRenderer.send('main-window-progress', { progress, size })
            progressBar.value = progress;
            progressBar.max = size;
        });

        launch.on('check', (progress, size) => {
            infoStarting.innerHTML = `파일 확인 중 ${((progress / size) * 100).toFixed(0)}%`
            ipcRenderer.send('main-window-progress', { progress, size })
            progressBar.value = progress;
            progressBar.max = size;
        });

        launch.on('estimated', (time) => {
            let hours = Math.floor(time / 3600);
            let minutes = Math.floor((time - hours * 3600) / 60);
            let seconds = Math.floor(time - hours * 3600 - minutes * 60);
            console.log(`${hours}h ${minutes}m ${seconds}s`);
        })

        launch.on('speed', (speed) => {
            console.log(`${(speed / 1067008).toFixed(2)} Mb/s`)
        })

        launch.on('patch', patch => {
            console.log(patch);
            ipcRenderer.send('main-window-progress-load')
            infoStarting.innerHTML = `NeoForge 설치 중...`
        });

        let synced = false
        launch.on('data', (e) => {
            if (!synced) { synced = true; sync.commit(); this.setDiscord(true) }
            progressBar.style.display = "none"
            if (configClient.launcher_config.closeLauncher == 'close-launcher') {
                ipcRenderer.send("main-window-hide")
            };
            new logger('Minecraft', '#36b030');
            ipcRenderer.send('main-window-progress-load')
            infoStarting.innerHTML = `게임 시작 중...`
            console.log(e);
        })

        launch.on('close', code => {
            reset()
            console.log('Close');
        });

        launch.on('error', err => {
            new popup().openPopup({
                title: '오류',
                content: err.error,
                color: 'red',
                options: true
            })
            reset()
            console.log(err);
        });
    }

    // Mods whose authors disabled third-party distribution can't be auto-downloaded. The player
    // downloads them from CurseForge in a browser; we pick them up from the Downloads folder by hash.
    async ensureManualFiles(instance, gamePath) {
        const manual = instance.manual || []
        if (!manual.length) return true
        const fs = require('fs')
        const path = require('path')
        const os = require('os')
        const crypto = require('crypto')
        const hashOf = (p) => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex')
        const instDir = path.join(gamePath, 'instances', instance.name)
        const downloads = path.join(os.homedir(), 'Downloads')
        let candidates = []
        try { candidates = fs.readdirSync(downloads).map(n => path.join(downloads, n)).filter(p => { try { return fs.statSync(p).isFile() } catch { return false } }) } catch { }

        const missing = []
        for (const f of manual) {
            const dest = path.join(instDir, f.path)
            if (fs.existsSync(dest) && hashOf(dest) === f.hash) continue
            // 다운로드 폴더에서 같은 크기 → 같은 해시인 파일 찾기 (브라우저가 이름을 바꿔도 찾음)
            const hit = candidates.find(p => { try { return fs.statSync(p).size === f.size && hashOf(p) === f.hash } catch { return false } })
            if (hit) {
                fs.mkdirSync(path.dirname(dest), { recursive: true })
                fs.copyFileSync(hit, dest)
                console.log(`manual file installed from Downloads: ${f.path}`)
                continue
            }
            missing.push(f)
        }
        if (!missing.length) return true

        const items = missing.map((f, i) => `<div class="manual-item"><span>${escapeHtml(f.name)}</span><button class="manual-open" data-i="${i}">다운로드 페이지 열기</button></div>`).join('')
        new popup().openPopup({
            title: `직접 받아야 하는 모드 ${missing.length}개`,
            content: `<p>이 모드들은 제작자가 런처 자동 다운로드를 막아 두었습니다.<br>각 페이지에서 <b>Download</b> 를 눌러 <b>다운로드 폴더</b>에 받은 뒤 다시 <b>PLAY</b>를 누르세요.<br>런처가 다운로드 폴더에서 자동으로 찾아 넣습니다.</p>${items}`,
            color: 'var(--color)',
            options: true
        })
        document.querySelectorAll('.manual-open').forEach(btn => btn.addEventListener('click', () => {
            const url = missing[Number(btn.dataset.i)].page
            if (/^https:\/\/www\.curseforge\.com\//.test(url)) shell.openExternal(url)
        }))
        return false
    }

    // minecraft-java-core passes the vanilla log4j config as a bare "C:/..." path, which log4j
    // rejects on Windows (MalformedURLException). A later -D wins, so pass the same file as a file:// URI.
    logConfigArg(gamePath, mcVersion) {
        const fs = require('fs')
        const path = require('path')
        const { pathToFileURL } = require('url')
        let id = 'client-1.12.xml'
        try { id = JSON.parse(fs.readFileSync(path.join(gamePath, 'versions', mcVersion, `${mcVersion}.json`), 'utf8')).logging.client.file.id } catch { }
        return `-Dlog4j.configurationFile=${pathToFileURL(path.join(gamePath, 'assets', 'log_configs', id)).href}`
    }

    getdate(e) {
        let date = new Date(e)
        return isNaN(date) ? '' : `${date.getFullYear()}.${date.getMonth() + 1}.${date.getDate()}`
    }
}
export default Home;
