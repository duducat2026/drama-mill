// PM2 进程配置 —— 本地与云端通用（免 Docker 部署）
// 用法: pm2 start ecosystem.config.cjs / pm2 stop ecosystem.config.cjs
const fs = require('node:fs')
const path = require('node:path')
const envFile = path.join(__dirname, 'backend', '.env')
const backendEnv = fs.existsSync(envFile)
  ? require('./backend/node_modules/dotenv').parse(fs.readFileSync(envFile))
  : {}

module.exports = {
  apps: [
    {
      name: 'drama-mill',
      // tsx 直接运行 TS 源码，与 npm start 一致
      script: 'node_modules/.bin/tsx',
      args: 'src/bootstrap.ts',
      cwd: __dirname + '/backend',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || backendEnv.PORT || 5679,
        // 统一按北京时间输出日志与相对时间；系统时区仅在 deploy.sh --set-timezone 时修改
        TZ: 'Asia/Shanghai'
      },
      // 崩溃自动重启与日志；fork 模式单实例（应用内有内存任务状态，不能用 cluster）
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      out_file: __dirname + '/logs/app-out.log',
      error_file: __dirname + '/logs/app-error.log',
      merge_logs: true,
      time: true,
      // 单机单实例即可（应用内有内存任务状态）
      instances: 1,
      // 内存兜底：RSS 超 1G 自动重启，避免单进程堆膨胀后被系统 OOM 直接杀掉（拿不到退出钩子）
      max_memory_restart: '1G'
    }
  ]
}
