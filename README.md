# 日巡 · 光伏运维管理

面向分布式户用光伏项目的运营和现场工作台。桌面端管理站点、施工并网、库存、工单、巡检、调度及月报。独立移动版用于上门导航、现场记录和施工任务。界面支持简体中文、英语和泰语。

## 前端开发与构建

前端基于 React + TypeScript + Vite + Tailwind CSS + Radix UI + Recharts + Leaflet 构建：

```sh
npm install
npm run dev      # 本地开发预览
npm run build    # 类型检查并输出构建产物到 dist/
```

构建完成后，可通过以下方式预览 `dist/`：

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

打开 `http://127.0.0.1:8000/`，从顶部进入移动版。也可以直接打开 `http://127.0.0.1:8000/mobile.html`。产品需求文档可在应用中切换语言，也可直接阅读 [简体中文](dist/prd.md)、[English](dist/prd.en.md) 和 [ไทย](dist/prd.th.md)。

## 运行登录版

`server/` 提供用户名和密码登录，使用 SQLite 保存账号及会话。下面的命令在仓库根目录运行，使用本地 HTTP 和临时状态目录：

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r server/requirements.txt
export SOLAR_STATE="$PWD/.solar-state"
export SOLAR_ALLOW_HTTP=1
install -d -m 700 "$SOLAR_STATE"
(umask 077; test -s "$SOLAR_STATE/secret" || openssl rand -hex 32 > "$SOLAR_STATE/secret")
python3 server/app.py set-user demo
```

最后一条命令等待从标准输入读取一行长度为 8 至 256 个字符的密码。输入后，启动应用：

```sh
gunicorn --bind 127.0.0.1:8000 --chdir server app:app
```

打开 `http://127.0.0.1:8000/solar-ops/`。使用 Nginx 部署时，将 `/solar-ops/` 和 `/solar-ops` 转发给 Gunicorn，保留原始路径，并启用 HTTPS。部署时保持 `SOLAR_ALLOW_HTTP` 未设置，由服务进程读写持久化的 `SOLAR_STATE`。

站点和工单样本为虚构数据。演示时新增的业务记录保存在当前浏览器，登录版按账号区分本机数据。地图底图与 Google Maps 导航需要联网。
