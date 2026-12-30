<p align="center">
  <img src="./desktop/assets/icon.png" width="84" height="84" alt="Eorzea Cursor Icon" />
</p>

<h1 align="center">Eorzea Cursor（艾欧泽亚指针伴侣）</h1>

<p align="center">
  模仿 Cat Cursor 制作的《最终幻想14》桌面鼠标伴侣，目前首发角色为 M6S 零式羊。
</p>

<p align="center">
  <a href="https://github.com/isRoy/eorzea-cursor/releases/latest"><strong>GitHub 下载</strong></a>
  &nbsp;·&nbsp;
  <a href="https://wwbho.lanzoum.com/iBoB64l9pm4b"><strong>蓝奏云下载（密码 ayzq）</strong></a>
  &nbsp;·&nbsp;
  <a href="https://isroy.github.io/eorzea-cursor/"><strong>浏览器在线试玩</strong></a>
  &nbsp;·&nbsp;
  <a href="#使用与互动">使用说明</a>
</p>

<p align="center">
  <img src="./docs/yan-preview.png" alt="Eorzea Cursor 三款皮肤预览" width="760" />
</p>

## 下载（Windows）

- **GitHub Releases（推荐，附 SHA256 校验）**：前往 [Latest Release](https://github.com/isRoy/eorzea-cursor/releases/latest) 下载 `Eorzea-Cursor-*-win-x64-portable.exe`（或 `.zip` 压缩包，约 81 MB），双击即可运行，无需安装。
- **国内网盘分流（蓝奏云，免登录不限速）**：[点击下载便携压缩包](https://wwbho.lanzoum.com/iBoB64l9pm4b)（提取码：`ayzq`，解压后双击 `.exe` 即可运行）。
- **免下载在线预览**：直接打开 [GitHub Pages 在线试玩场](https://isroy.github.io/eorzea-cursor/) 即可在网页里先体验动作和手感。

> 首次打开 `.exe` 时若 Windows SmartScreen 提示“已保护你的电脑”，点「更多信息 → 仍要运行」即可。本项目为个人免费开源软件，未购买商业代码签名证书，全部源码公开，也可以按下方步骤自行编译打包。

## 使用与互动

关闭设置窗口后程序不会退出，羊羊会留在右下角系统托盘继续运行；左键点托盘图标可重新打开设置，右键菜单可快速切皮肤、切伤害数字模式、放松鼠或退出。

| 操作 | 效果 |
| :--- | :--- |
| 移动鼠标 | 360° 转向并一蹦一跳跟走，不越过底部任务栏 |
| 左键点击 | 小羊头槌；伤害数字飘字**默认关闭**，可在设置/托盘切换为「仅强化 / 仅连击 / 每次点击」 |
| 右键点击 | 蓝色挑衅图标 + 羊羊第一人称台词气泡 |
| 左键拖拽 | 咬住跟着拖行 |
| 鼠标滚轮 | 原地 360° 羊毛球翻滚 |
| 狂甩鼠标 | 原地晕羊转圈 |
| 静止发呆 | 自动低头吃草 → 趴下睡觉 Zzz |
| 伤害提高 | 狂暴连点鼠标（或在设置中主动放一只松鼠）时触发，与松鼠贴贴并强化攻击，数秒后自动恢复，也可点「团灭重开」立即重置 |

### 全局快捷键

- `Ctrl + Alt + Y`：老板键（一键暂停隐藏 / 恢复显示）
- `Ctrl + Alt + D`：循环切换伤害数字飘字模式（`关闭` → `仅强化` → `仅连击` → `每次点击`）

### 设置面板

内置 3 款皮肤（经典零式羊 / 糖糖绘本羊 / 狂暴烤全羊）、体型/速度/透明度滑块、光标落点效果（`关闭` / `点击光环` / `常驻光点`）、伤害数字飘字 4 档开关、**对话气泡开关**、**松鼠贴贴彩蛋开关**、合成音效开关、全屏游戏/视频自动隐藏与开机自启动，自动跟随 Windows 浅色/深色主题。

<p align="center">
  <img src="./docs/settings-preview.png" alt="Eorzea Cursor 桌面设置界面" width="360" />
</p>

## 本地开发与自行构建

环境要求：Node.js 20+、`pnpm`。

```bash
pnpm install

# 启动 Web 试玩场（默认 http://127.0.0.1:5173）
pnpm dev

# 启动 Electron 桌面调试版
pnpm desktop:dev

# 打包 Windows 免安装目录版（desktop/release/win-unpacked/）
pnpm desktop:pack

# 打包 Windows 单文件便携版 .exe（desktop/release/）
pnpm desktop:dist
```

## 项目结构

- `web/`：2.5D 投影骨骼渲染引擎、物理与状态机、程序化合成音效、M6S 零式羊角色，以及试玩场（`index.html`）、透明浮层（`overlay.html`）与设置窗（`settings.html`）。
- `desktop/`：Electron Windows 桌面壳，负责全局鼠标/滚轮钩子（`uiohook-napi`）、透明穿透浮层、托盘菜单、快捷键、全屏检测与打包配置。

## 版权与免责声明

- 本项目全部程序代码、2.5D 程序化角色绘制与合成音效均为原创，代码采用 [MIT License](./LICENSE) 开源。
- 本项目为非官方、完全免费的《最终幻想14》社区同人二次创作项目，不涉及商业化、不解包任何游戏资产，也不会修改或注入游戏客户端。
- *FINAL FANTASY XIV* 及相关设定版权归 © SQUARE ENIX 所有。
