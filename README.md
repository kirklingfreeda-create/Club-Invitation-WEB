# 飞盘社 · 入社邀请

深圳大学飞盘社的 Web 入社邀请。打开页面后，先看到一台可交互的 iPhone：锁屏亮起、消息弹入，点开通知后解锁到登机牌，填写名字、扫过登机牌，最后展开一封入社信。

仓库地址：[github.com/kirklingfreeda-create/Club-Invitation-WEB](https://github.com/kirklingfreeda-create/Club-Invitation-WEB)

## 体验流程

1. **锁屏** — 天空墙纸、时间、手电筒 / 相机快捷键，以及一条「你收到了一条消息」通知。
2. **解锁** — 点击消息条，锁屏上滑，露出登机牌。
3. **登机牌** — 填写名字，领取专属登机牌。
4. **扫描** — 把登机牌滑过扫描区。
5. **信件** — 展开纸质入社邀请，纸面带体积感和轻微波动。

## 本地预览

站点是静态页面，入口在 `dist/`。

```bash
cd dist
python _serve.py
```

浏览器打开 [http://127.0.0.1:8802/](http://127.0.0.1:8802/)（默认端口 `8802`）。

也可使用任意静态服务器，例如：

```bash
npx serve dist
```

## 技术说明

- Three.js 渲染 iPhone 模型与屏幕贴图
- 锁屏 / 登机牌画在 2D Canvas 上，再贴到手机玻璃
- 纯前端，无构建步骤；`dist/vendor` 已包含 Three.js 与加载器
- GitHub Actions 将 `dist` 发布到 GitHub Pages

主要文件：

| 路径 | 作用 |
| --- | --- |
| `dist/index.html` | 邀请页入口 |
| `dist/script.js` | 手机场景、锁屏、解锁、登机牌 |
| `dist/scanner.js` | 登机牌扫描 |
| `dist/letter-paper.js` | 入社信件纸张 |
| `dist/styles.css` | 页面与 HUD 样式 |
| `dist/assets/` | 墙纸、登机牌、信件、手机 GLB |

## GitHub Pages

推送到 `main` 后，工作流 `.github/workflows/pages.yml` 会部署 `dist/`。在仓库 **Settings → Pages** 中将 Source 设为 GitHub Actions。发布后地址一般为：

https://kirklingfreeda-create.github.io/Club-Invitation-WEB/
