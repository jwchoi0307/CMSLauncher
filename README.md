# CMS Launcher

시즌제 마인크래프트 모드팩 런처. [Selvania Launcher](https://github.com/luuxis/Selvania-Launcher) by **Luuxis** 의 포크입니다. 원본 설명과 사용 조건은 [docs/README.md](docs/README.md) 에 그대로 있습니다.
라이선스는 `LICENSE.md` (Luuxis License v1.0) 를 그대로 따릅니다. 판매할 수 없습니다.

글꼴: Pretendard, Barlow Condensed (SIL OFL 1.1, `src/assets/fonts/*-LICENSE.txt`)

## 개발

```
npm ci
npm start
```

## 새 버전 배포

1. `package.json` 의 `version` 을 올립니다 (예: 1.0.0 → 1.0.1).
2. 커밋하고 같은 번호의 태그를 올립니다: `git tag v1.0.1`, `git push origin HEAD v1.0.1`
3. GitHub Actions 가 설치 파일을 만들어 **초안 릴리스**로 올립니다.
4. Releases 에서 확인하고 **Publish release** 를 누르면 플레이어 런처가 다음 실행 때 자동 업데이트됩니다.
