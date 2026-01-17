# PA 广播系统 (局域网 1对多架构)

一套包含控制端和大屏播放端的局域网广播系统，支持 TTS、实时语音 (WebRTC) 和文字同步广播。

## 核心功能

- **内容类型**: 支持 TTS 文本转语音、实时语音喊话、文字显示。
- **实时喊话**: 基于 WebRTC 实现按讲式 (PTT) 语音传输，几乎零延迟。
- **定向播放**: 支持单个播放端、分组播放端或全部播放端定向广播。
- **定时任务**: 服务端稳定执行定时广播任务。
- **紧急广播**: 具备最高优先级，可强制中断当前播放内容。
- **设备管理**: 播放端自动注册，支持分组管理。

## 技术选型

- **后端**: Node.js, Express, Socket.io
- **前端**: HTML5, JavaScript (Web Speech API, WebRTC)
- **通讯**: WebSocket (控制指令), WebRTC (实时音频)

## 部署说明

### 环境准备
- 安装 [Node.js](https://nodejs.org/) (推荐 v14 或更高版本)。

### 安装与运行
1. 克隆或下载本代码到局域网内的某台 PC。
2. 在项目根目录下运行安装依赖：
   ```bash
   npm install
   ```
3. 启动服务端：
   ```bash
   node server/index.js
   ```
4. 访问系统：
   - **控制端**: 在浏览器打开 `http://<服务器IP>:3000/controller/index.html`
   - **播放端**: 在播放端 PC 浏览器打开 `http://<服务器IP>:3000/display/index.html`

### 注意事项
- **音频权限**: 由于浏览器安全策略，播放端首次加载后需点击页面任意位置以激活音频播放权限。
- **HTTPS/局域网安全**: WebRTC 在非 localhost 环境下通常需要 HTTPS。在局域网部署时，建议使用自签名证书配置 HTTPS 或在浏览器中将该 IP 设为安全源 (`unsafely-treat-insecure-origin-as-secure`)。

## 目录结构
- `server/`: 后端逻辑与 WebSocket 服务。
- `public/controller/`: 控制端界面。
- `public/display/`: 播放端界面。
- `uploads/`: 预录音频文件存放目录。
