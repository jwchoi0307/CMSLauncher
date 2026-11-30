/**
 * @author Luuxis
 * Luuxis License v1.0 (voir fichier LICENSE pour les détails en FR/EN)
 */

import { changePanel, accountSelect, database, Slider, config, setStatus, popup, gamePath, defaultGamePath, setBackground } from '../utils.js'
const { ipcRenderer, shell } = require('electron');
const os = require('os');

class Settings {
    static id = "settings";
    async init(config) {
        this.config = config;
        this.db = new database();
        this.navBTN()
        this.accounts()
        this.ram()
        this.javaPath()
        this.resolution()
        this.launcher()
        this.gameFolder()
    }

    navBTN() {
        document.querySelector('.nav-box').addEventListener('click', e => {
            if (e.target.classList.contains('nav-settings-btn')) {
                let id = e.target.id

                let activeSettingsBTN = document.querySelector('.active-settings-BTN')
                let activeContainerSettings = document.querySelector('.active-container-settings')

                if (id == 'save') {
                    if (activeSettingsBTN) activeSettingsBTN.classList.toggle('active-settings-BTN');
                    document.querySelector('#account').classList.add('active-settings-BTN');

                    if (activeContainerSettings) activeContainerSettings.classList.toggle('active-container-settings');
                    document.querySelector(`#account-tab`).classList.add('active-container-settings');
                    return changePanel('home')
                }

                if (activeSettingsBTN) activeSettingsBTN.classList.toggle('active-settings-BTN');
                e.target.classList.add('active-settings-BTN');

                if (activeContainerSettings) activeContainerSettings.classList.toggle('active-container-settings');
                document.querySelector(`#${id}-tab`).classList.add('active-container-settings');
            }
        })
    }

    accounts() {
        document.querySelector('.accounts-list').addEventListener('click', async e => {
            let popupAccount = new popup()
            try {
                let id = e.target.id
                if (e.target.classList.contains('account')) {
                    popupAccount.openPopup({
                        title: '로그인',
                        content: '잠시만 기다려 주세요...',
                        color: 'var(--color)'
                    })

                    if (id == 'add') {
                        document.querySelector('.cancel-home').style.display = 'inline'
                        return changePanel('login')
                    }

                    let account = await this.db.readData('accounts', id);
                    let configClient = await this.setInstance(account);
                    await accountSelect(account);
                    configClient.account_selected = account.ID;
                    return await this.db.updateData('configClient', configClient);
                }

                if (e.target.classList.contains("delete-profile")) {
                    popupAccount.openPopup({
                        title: '로그인',
                        content: '잠시만 기다려 주세요...',
                        color: 'var(--color)'
                    })
                    await this.db.deleteData('accounts', id);
                    let deleteProfile = document.getElementById(`${id}`);
                    let accountListElement = document.querySelector('.accounts-list');
                    accountListElement.removeChild(deleteProfile);

                    if (accountListElement.children.length == 1) return changePanel('login');

                    let configClient = await this.db.readData('configClient');

                    if (configClient.account_selected == id) {
                        let allAccounts = await this.db.readAllData('accounts');
                        configClient.account_selected = allAccounts[0].ID
                        accountSelect(allAccounts[0]);
                        let newInstanceSelect = await this.setInstance(allAccounts[0]);
                        configClient.instance_select = newInstanceSelect.instance_select
                        return await this.db.updateData('configClient', configClient);
                    }
                }
            } catch (err) {
                console.error(err)
            } finally {
                popupAccount.closePopup();
            }
        })
    }

    async setInstance(auth) {
        let configClient = await this.db.readData('configClient')
        let instanceSelect = configClient.instance_select
        let instancesList = await config.getInstanceList()

        for (let instance of instancesList) {
            if (instance.whitelistActive) {
                let whitelist = instance.whitelist.find(whitelist => whitelist == auth.name)
                if (whitelist !== auth.name) {
                    if (instance.name == instanceSelect) {
                        let newInstanceSelect = instancesList.find(i => i.whitelistActive == false)
                        configClient.instance_select = newInstanceSelect.name
                        await setStatus(newInstanceSelect.status)
                    }
                }
            }
        }
        return configClient
    }

    async ram() {
        let config = await this.db.readData('configClient');
        let totalMem = Math.trunc(os.totalmem() / 1073741824 * 10) / 10;
        let freeMem = Math.trunc(os.freemem() / 1073741824 * 10) / 10;

        document.getElementById("total-ram").textContent = `${totalMem} GB`;
        document.getElementById("free-ram").textContent = `${freeMem} GB`;

        let sliderDiv = document.querySelector(".memory-slider");
        sliderDiv.setAttribute("max", Math.trunc((80 * totalMem) / 100));

        let ram = config?.java_config?.java_memory ? {
            ramMin: config.java_config.java_memory.min,
            ramMax: config.java_config.java_memory.max
        } : { ramMin: "1", ramMax: "2" };

        if (totalMem < ram.ramMin) {
            config.java_config.java_memory = { min: 1, max: 2 };
            this.db.updateData('configClient', config);
            ram = { ramMin: "1", ramMax: "2" }
        };

        let slider = new Slider(".memory-slider", parseFloat(ram.ramMin), parseFloat(ram.ramMax));

        let minSpan = document.querySelector(".slider-touch-left span");
        let maxSpan = document.querySelector(".slider-touch-right span");

        minSpan.setAttribute("value", `${ram.ramMin} GB`);
        maxSpan.setAttribute("value", `${ram.ramMax} GB`);

        slider.on("change", async (min, max) => {
            let config = await this.db.readData('configClient');
            minSpan.setAttribute("value", `${min} GB`);
            maxSpan.setAttribute("value", `${max} GB`);
            config.java_config.java_memory = { min: min, max: max };
            await this.db.updateData('configClient', config);
            document.dispatchEvent(new CustomEvent('ram-changed', { detail: max }));
        });
    }

    async javaPath() {
        let javaPathText = document.querySelector(".java-path-txt")
        javaPathText.textContent = `${await gamePath(this.config)}/runtime`;

        let configClient = await this.db.readData('configClient')
        let javaPath = configClient?.java_config?.java_path || '런처에 포함된 자바 사용';
        let javaPathInputTxt = document.querySelector(".java-path-input-text");
        let javaPathInputFile = document.querySelector(".java-path-input-file");
        javaPathInputTxt.value = javaPath;

        document.querySelector(".java-path-set").addEventListener("click", async () => {
            javaPathInputFile.value = '';
            javaPathInputFile.click();
            await new Promise((resolve) => {
                let interval;
                interval = setInterval(() => {
                    if (javaPathInputFile.value != '') resolve(clearInterval(interval));
                }, 100);
            });

            if (javaPathInputFile.value.replace(".exe", '').endsWith("java") || javaPathInputFile.value.replace(".exe", '').endsWith("javaw")) {
                let configClient = await this.db.readData('configClient')
                let file = javaPathInputFile.files[0].path;
                javaPathInputTxt.value = file;
                configClient.java_config.java_path = file
                await this.db.updateData('configClient', configClient);
            } else alert("파일 이름은 java 또는 javaw 여야 합니다");
        });

        document.querySelector(".java-path-reset").addEventListener("click", async () => {
            let configClient = await this.db.readData('configClient')
            javaPathInputTxt.value = '런처에 포함된 자바 사용';
            configClient.java_config.java_path = null
            await this.db.updateData('configClient', configClient);
        });
    }

    // 게임 저장 위치 변경: 복사만 하고 원본은 지우지 않음 (utils/gameFolder.js)
    async gameFolder() {
        const path = require('path');
        const folder = require(`${__dirname}/assets/js/utils/gameFolder.js`);
        const text = document.querySelector('.game-path-text');
        const draw = async () => {
            const current = path.resolve(await gamePath(this.config));
            text.value = current;
            document.querySelector('.java-path-txt').textContent = path.join(current, 'runtime');
        }
        const message = (title, content) => {
            const box = new popup();
            box.openPopup({ title, content: '', color: 'var(--color)', options: true });
            document.querySelector('.popup-content').textContent = content;
        }
        const save = async (value) => {
            let configClient = await this.db.readData('configClient');
            configClient.launcher_config.game_path = value;
            await this.db.updateData('configClient', configClient);
            await draw();
        }

        const move = async (target, hasGame, value) => {
            const current = path.resolve(await gamePath(this.config));
            if (hasGame) {
                if (!confirm(`${target}\n\n이 위치에 이미 게임 파일이 있어 그 파일을 사용합니다.\n지금 위치의 월드와 설정은 복사되지 않습니다. 계속할까요?`)) return;
                await save(value);
                return message('저장 위치를 바꿨습니다', target);
            }
            if (!folder.hasGame(current)) {
                await save(value);
                return message('저장 위치를 바꿨습니다', target);
            }
            document.body.dataset.folderBusy = '1';
            const box = new popup();
            box.openPopup({ title: '게임 파일 복사 중', content: '', color: 'var(--color)' });
            const content = document.querySelector('.popup-content');
            document.querySelector('.popup-options').style.display = 'none';
            content.textContent = '준비 중...';
            try {
                await folder.copy(current, target, (done, total) => {
                    content.textContent = `${total ? Math.floor(done / total * 100) : 100}% (${(done / 1e9).toFixed(1)} / ${(total / 1e9).toFixed(1)}GB) · 런처를 닫지 마세요`;
                });
                await save(value);
                message('저장 위치를 바꿨습니다', `새 위치에서 잘 되는지 확인한 뒤, 예전 폴더는 직접 지워도 됩니다: ${current}`);
            } catch (e) {
                console.error(e);
                message('옮기지 못했습니다', `${e.message} 저장 위치는 그대로입니다.`);
            } finally {
                delete document.body.dataset.folderBusy;
            }
        }
        const blocked = () => {
            if (document.body.dataset.folderBusy) return true;
            if (!document.body.dataset.gameBusy) return false;
            message('지금은 바꿀 수 없습니다', '게임을 종료한 뒤 다시 시도하세요.');
            return true;
        }

        document.querySelector('.game-path-set').addEventListener('click', async () => {
            if (blocked()) return;
            const chosen = await ipcRenderer.invoke('select-folder');
            if (!chosen) return;
            const launcherDir = process.env.NODE_ENV === 'dev' ? null : path.dirname(process.execPath);
            const p = folder.plan(chosen, path.resolve(await gamePath(this.config)), launcherDir);
            if (p.same) return;
            if (p.error) return message('이 위치는 쓸 수 없습니다', p.error);
            await move(p.target, p.hasGame, p.target);
        });

        document.querySelector('.game-path-reset').addEventListener('click', async () => {
            if (blocked()) return;
            const target = path.resolve(await defaultGamePath(this.config));
            if (target === path.resolve(await gamePath(this.config))) return;
            if (!folder.hasGame(target) && require('fs').existsSync(target) && require('fs').readdirSync(target).length) return message('이 위치는 쓸 수 없습니다', `${target} 폴더에 다른 파일이 있습니다.`);
            await move(target, folder.hasGame(target), null);
        });

        document.querySelector('.game-path-open').addEventListener('click', async () => {
            const current = path.resolve(await gamePath(this.config));
            if (require('fs').existsSync(current)) shell.openPath(current);
        });
        await draw();
    }

    async resolution() {
        let configClient = await this.db.readData('configClient')
        let resolution = configClient?.game_config?.screen_size || { width: 1920, height: 1080 };

        let width = document.querySelector(".width-size");
        let height = document.querySelector(".height-size");
        let resolutionReset = document.querySelector(".size-reset");

        width.value = resolution.width;
        height.value = resolution.height;

        width.addEventListener("change", async () => {
            let configClient = await this.db.readData('configClient')
            configClient.game_config.screen_size.width = width.value;
            await this.db.updateData('configClient', configClient);
        })

        height.addEventListener("change", async () => {
            let configClient = await this.db.readData('configClient')
            configClient.game_config.screen_size.height = height.value;
            await this.db.updateData('configClient', configClient);
        })

        resolutionReset.addEventListener("click", async () => {
            let configClient = await this.db.readData('configClient')
            configClient.game_config.screen_size = { width: '854', height: '480' };
            width.value = '854';
            height.value = '480';
            await this.db.updateData('configClient', configClient);
        })
    }

    async launcher() {
        let configClient = await this.db.readData('configClient');

        let maxDownloadFiles = configClient?.launcher_config?.download_multi || 5;
        let maxDownloadFilesInput = document.querySelector(".max-files");
        let maxDownloadFilesReset = document.querySelector(".max-files-reset");
        maxDownloadFilesInput.value = maxDownloadFiles;

        maxDownloadFilesInput.addEventListener("change", async () => {
            let configClient = await this.db.readData('configClient')
            configClient.launcher_config.download_multi = maxDownloadFilesInput.value;
            await this.db.updateData('configClient', configClient);
        })

        maxDownloadFilesReset.addEventListener("click", async () => {
            let configClient = await this.db.readData('configClient')
            maxDownloadFilesInput.value = 5
            configClient.launcher_config.download_multi = 5;
            await this.db.updateData('configClient', configClient);
        })

        let themeBox = document.querySelector(".theme-box");
        let theme = configClient?.launcher_config?.theme || "auto";

        if (theme == "auto") {
            document.querySelector('.theme-btn-auto').classList.add('active-theme');
        } else if (theme == "dark") {
            document.querySelector('.theme-btn-sombre').classList.add('active-theme');
        } else if (theme == "light") {
            document.querySelector('.theme-btn-clair').classList.add('active-theme');
        }

        themeBox.addEventListener("click", async e => {
            if (e.target.classList.contains('theme-btn')) {
                let activeTheme = document.querySelector('.active-theme');
                if (e.target.classList.contains('active-theme')) return
                activeTheme?.classList.remove('active-theme');

                if (e.target.classList.contains('theme-btn-auto')) {
                    setBackground();
                    theme = "auto";
                    e.target.classList.add('active-theme');
                } else if (e.target.classList.contains('theme-btn-sombre')) {
                    setBackground(true);
                    theme = "dark";
                    e.target.classList.add('active-theme');
                } else if (e.target.classList.contains('theme-btn-clair')) {
                    setBackground(false);
                    theme = "light";
                    e.target.classList.add('active-theme');
                }

                let configClient = await this.db.readData('configClient')
                configClient.launcher_config.theme = theme;
                await this.db.updateData('configClient', configClient);
            }
        })

        const { DiscordStatus } = require(`${__dirname}/assets/js/utils/discord.js`);
        document.querySelectorAll('.discord-setting').forEach(el => el.hidden = !DiscordStatus.validId(this.config.discord?.client_id));
        const discordButtons = document.querySelectorAll('.discord-btn');
        const drawDiscord = (on) => discordButtons.forEach(b => b.classList.toggle('active-discord', (b.dataset.on === '1') === on));
        drawDiscord(configClient?.launcher_config?.discord !== false);
        discordButtons.forEach(btn => btn.addEventListener('click', async () => {
            const on = btn.dataset.on === '1';
            let configClient = await this.db.readData('configClient')
            configClient.launcher_config.discord = on;
            await this.db.updateData('configClient', configClient);
            drawDiscord(on);
            document.dispatchEvent(new CustomEvent('discord-setting', { detail: on }));
        }))

        let closeBox = document.querySelector(".close-box");
        let closeLauncher = configClient?.launcher_config?.closeLauncher || "close-launcher";

        if (closeLauncher == "close-launcher") {
            document.querySelector('.close-launcher').classList.add('active-close');
        } else if (closeLauncher == "close-all") {
            document.querySelector('.close-all').classList.add('active-close');
        } else if (closeLauncher == "close-none") {
            document.querySelector('.close-none').classList.add('active-close');
        }

        closeBox.addEventListener("click", async e => {
            if (e.target.classList.contains('close-btn')) {
                let activeClose = document.querySelector('.active-close');
                if (e.target.classList.contains('active-close')) return
                activeClose?.classList.toggle('active-close');

                let configClient = await this.db.readData('configClient')

                if (e.target.classList.contains('close-launcher')) {
                    e.target.classList.toggle('active-close');
                    configClient.launcher_config.closeLauncher = "close-launcher";
                    await this.db.updateData('configClient', configClient);
                } else if (e.target.classList.contains('close-all')) {
                    e.target.classList.toggle('active-close');
                    configClient.launcher_config.closeLauncher = "close-all";
                    await this.db.updateData('configClient', configClient);
                } else if (e.target.classList.contains('close-none')) {
                    e.target.classList.toggle('active-close');
                    configClient.launcher_config.closeLauncher = "close-none";
                    await this.db.updateData('configClient', configClient);
                }
            }
        })
    }
}
export default Settings;