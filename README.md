# 音游机房排卡板（maimai / CHUNITHM / 音击 / SDVX）

专为实体音游机房 / 私人机台打造的轻量级多端排卡与叫号系统，采用**机厅亚克力排卡轨道板**视觉设计，支持 **GitHub Pages 免费静态托管 + Supabase 免费云端实时同步**（无数据库时自动降级为本机多窗口演示模式）。

## 核心功能

- **预置 4 款音游与 5 台机位（支持后台自由增删）**
  - **舞萌 maimai DX（2 台：1号机 & 2号机）**：两台合并共用一条排卡队列，哪台空了就呼叫下一组；采用极简双模式：**单人拼机**（每人填自己昵称即可，自动按严格顺位两两组成 2P）与 **单人单刷**（强制填写备注，永不被拆拼，也支持一键「改拼机」）。2P 拼机支持**单人退排**，系统会自动跳过单刷玩家，将后方双人队依次拆分顺位前补组成新双人组。
  - **中二节奏 CHUNITHM（1 台，单人）**
  - **音击 O.N.G.E.K.I.（1 台，单人）**
  - **SOUND VOLTEX / SDVX（1 台，单人）**
- **贴合机厅习惯的排卡交互**
  - 无需注册账号，填写昵称即排卡（自动记住上次昵称）。
  - **打完并一键续排**：结束本局自动把玩家排到队尾，同时若有其他等待玩家则自动呼叫下一组上机。
  - **过号 / 暂离顺延**：人暂时不在时往后顺延一位并记录顺延次数，不直接踢出。
- **电视 / iPad 大屏语音看板模式**
  - 高对比度暗棚灯箱界面，适合 4–5 米外清晰阅读全场所有机台状态与下一组顺位。
  - 到号时自动弹出醒目叫号横幅 + 合成电子提示音 + 浏览器中文语音播报。
- **管理员口令模式**
  - 默认口令 `1234`（可在设置中修改）：解锁后可增删游戏与机台数、上下调整顺位、编辑/移除任意排卡、强制下机与清空队列。
- **扫码免配直连**
  - 接入临时 Supabase 后，点击顶部「扫码」展示二维码，其他玩家手机扫码打开即可自动载入云端配置，无需手动填 Key。

---

## 本地运行与测试

```bash
npm install
npm run dev      # 本地开发预览
npm test         # 运行排卡引擎单元测试
npm run build    # 生成静态发布产物 dist/
```

---

## 免费部署方案：GitHub Pages + Supabase 免费版

### 第 1 步：创建临时 Supabase 免费数据库（3 分钟）

1. 访问 [supabase.com](https://supabase.com/) 注册并新建一个免费 Project（免信用卡）。
2. 打开项目左侧 **SQL Editor** → **New query**，将本仓库 [supabase/schema.sql](./supabase/schema.sql) 的全部内容粘贴进去并点击 **Run**（也可以在网页内「机台与云端设置」里点「一键复制建表 SQL」）。
3. 进入 **Project Settings → API**，复制：
   - **Project URL**（例如 `https://xxxx.supabase.co`）
   - **Publishable / anon public key**

### 第 2 步：部署静态前端到 GitHub Pages（全自动）

1. 将本项目推送到你的 GitHub 仓库（默认分支 `main`）。
2. 打开 GitHub 仓库的 **Settings → Pages**，在 **Build and deployment → Source** 中选择 **GitHub Actions**。
3. （可选，推荐）如果你想所有打开网址的人默认直接连上数据库，可在仓库 **Settings → Secrets and variables → Actions → Variables** 中新增：
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. 每次推送到 `main` 分支，[.github/workflows/deploy.yml](./.github/workflows/deploy.yml) 会自动构建并发布到 GitHub Pages。

> **免重建临时连接技巧**：即使你没有在 GitHub Actions 里填环境变量，也可以直接在已发布的网页里进入「机台与云端设置」粘贴 URL 和 Key；连接成功后点击「扫码」让房间里的小伙伴扫一下，大家的手机会自动记住该临时数据库配置并实时同步！
