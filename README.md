# MEIJIA Nova Defense (MEIJIA 新星防御)

这是一个基于 React + Vite + Tailwind CSS 开发的高性能塔防游戏。

## 🚀 快速部署到 Vercel

1. **上传到 GitHub**:
   - 在 GitHub 上创建一个新的仓库。
   - 将本地代码推送到仓库：
     ```bash
     git init
     git add .
     git commit -m "Initial commit"
     git branch -M main
     git remote add origin https://github.com/您的用户名/仓库名.git
     git push -u origin main
     ```

2. **连接到 Vercel**:
   - 登录 [Vercel 控制台](https://vercel.com)。
   - 点击 **"Add New"** -> **"Project"**。
   - 导入您刚刚创建的 GitHub 仓库。
   - 在 **Environment Variables** 中添加 `GEMINI_API_KEY`（如果您的游戏逻辑中使用了 AI 功能）。
   - 点击 **"Deploy"**。

## 🛠 开发环境运行

```bash
npm install
npm run dev
```

## 📦 构建生产版本

```bash
npm run build
```
构建后的文件将生成在 `dist` 目录中。
