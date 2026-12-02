const fs = require("fs");

const builder = require('electron-builder')
const JavaScriptObfuscator = require('javascript-obfuscator');
const png2icons = require('png2icons');
const { Jimp, JimpMime } = require('jimp');

const { preductname, version, repository } = require('./package.json');

// 자동 업데이트가 확인할 저장소 = package.json 의 repository.url
// LOCAL_BUILD=1 : 저장소 없이 시험용으로만 빌드 / PUBLISH=1 : GitHub 에 초안(draft) 릴리스로 업로드 (GitHub Actions 에서 사용)
const [, owner, repo] = repository.url.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/) || [];
const LOCAL = process.env.LOCAL_BUILD === '1';
const PUBLISH = process.env.PUBLISH === '1';

class Index {
    async init() {
        this.obf = true
        this.Fileslist = []
        process.argv.forEach(async val => {
            if (val.startsWith('--icon')) {
                return this.iconSet(val.split('=')[1])
            }

            if (val.startsWith('--obf')) {
                this.obf = JSON.parse(val.split('=')[1])
                this.Fileslist = this.getFiles("src");
            }

            if (val.startsWith('--build')) {
                let buildType = val.split('=')[1]
                if (buildType == 'platform') return await this.buildPlatform()
            }
        });
    }

    async Obfuscate() {
        if (fs.existsSync("./app")) fs.rmSync("./app", { recursive: true })

        for (let path of this.Fileslist) {
            let fileName = path.split('/').pop()
            let extFile = fileName.split(".").pop()
            let folder = path.replace(`/${fileName}`, '').replace('src', 'app')

            if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true })

            if (extFile == 'js') {
                let code = fs.readFileSync(path, "utf8");
                code = code.replace(/src\//g, 'app/');
                if (this.obf) {
                    await new Promise((resolve) => {
                        console.log(`Obfuscate ${path}`);
                        let obf = JavaScriptObfuscator.obfuscate(code, { optionsPreset: 'medium-obfuscation', disableConsoleOutput: false });
                        resolve(fs.writeFileSync(`${folder}/${fileName}`, obf.getObfuscatedCode(), { encoding: "utf-8" }));
                    })
                } else {
                    console.log(`Copy ${path}`);
                    fs.writeFileSync(`${folder}/${fileName}`, code, { encoding: "utf-8" });
                }
            } else {
                fs.copyFileSync(path, `${folder}/${fileName}`);
            }
        }
    }

    async buildPlatform() {
        if (!LOCAL && (!owner || !repo || owner === 'OWNER' || owner.toLowerCase() === 'luuxis')) {
            console.error('package.json 의 repository.url 을 내 GitHub 저장소로 바꾸세요 (시험 빌드는 LOCAL_BUILD=1).');
            process.exitCode = 1;
            return;
        }
        console.log(`${preductname} ${version} → ${LOCAL ? '시험 빌드' : `${owner}/${repo}`}`);
        await this.Obfuscate();
        builder.build({
            publish: PUBLISH && !LOCAL ? 'always' : 'never',
            config: {
                afterPack: async (context) => {
                    if (context.electronPlatformName !== 'darwin' || context.arch !== builder.Arch.universal) return;
                    const app = require('path').join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
                    require('child_process').execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
                    console.log('ad-hoc signed', app);
                },
                generateUpdatesFilesForAllChannels: false,
                appId: 'cms.launcher',
                productName: preductname,
                copyright: `Copyright © 2020-${new Date().getFullYear()} Luuxis`,
                artifactName: "CMS-Launcher-${os}-${arch}.${ext}",
                extraMetadata: { main: 'app/app.js' },
                files: ["app/**/*", "package.json", "LICENSE.md"],
                directories: {
                    "output": "dist"
                },
                compression: 'normal',
                asar: true,
                electronDownload: {
                    cache: "./node_modules/.cache/electron"
                },
                nodeGypRebuild: false,
                npmRebuild: true,
                // 초안으로 올라가고, GitHub 에서 Publish 를 눌러야 플레이어에게 나갑니다.
                publish: LOCAL ? [{ provider: 'generic', url: 'http://localhost:8098' }] : [{ provider: 'github', owner, repo, releaseType: 'draft' }],
                win: {
                    icon: "./app/assets/images/icon/icon.ico",
                    target: [{
                        target: "nsis",
                        arch: "x64"
                    }]
                },
                nsis: {
                    oneClick: false,
                    perMachine: false,
                    allowToChangeInstallationDirectory: true,
                    createDesktopShortcut: true,
                    runAfterFinish: true
                },
                mac: {
                    icon: "./app/assets/images/icon/icon.icns",
                    category: "public.app-category.games",
                    identity: null,
                    hardenedRuntime: false,
                    gatekeeperAssess: false,
                    mergeASARs: true,
                    target: [{
                        target: "dmg",
                        arch: "universal"
                    },
                    {
                        target: "zip",
                        arch: "universal"
                    }]
                },
                dmg: {
                    sign: false,
                    contents: [
                        { x: 130, y: 220 },
                        { x: 410, y: 220, type: 'link', path: '/Applications' }
                    ],
                    artifactName: "CMS-Launcher-mac-${arch}.${ext}",
                    format: "ULFO"
                },
                linux: {
                    icon: "./app/assets/images/icon/icon.png",
                    target: [{
                        target: "AppImage",
                        arch: "x64"
                    }]
                }
            }
        }).then(() => {
            console.log('빌드 완료 → dist/')
        }).catch(err => {
            console.error('빌드 오류', err)
            process.exitCode = 1
        })
    }

    getFiles(path, file = []) {
        if (fs.existsSync(path)) {
            let files = fs.readdirSync(path);
            if (files.length == 0) file.push(path);
            for (let i in files) {
                let name = `${path}/${files[i]}`;
                if (fs.statSync(name).isDirectory()) this.getFiles(name, file);
                else file.push(name);
            }
        }
        return file;
    }

    async iconSet() {
        const buffer = fs.readFileSync('src/assets/images/icon/icon.png');
        let image = await Jimp.read(buffer);
        image = await image.resize({ w: 256, h: 256 }).getBuffer(JimpMime.png);
        fs.writeFileSync("src/assets/images/icon/icon.icns", png2icons.createICNS(image, png2icons.BILINEAR, 0));
        fs.writeFileSync("src/assets/images/icon/icon.ico", png2icons.createICO(image, png2icons.HERMITE, 0, false));
        fs.writeFileSync("src/assets/images/icon/icon.png", image);
    }
}

new Index().init();
