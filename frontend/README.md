# Andrew 前端

本目录已切换为与 [1Panel](https://github.com/1Panel-dev/1Panel) 对齐启发的前端技术栈，**不再维护手写 React/Tailwind 复刻**。当前实现以 React 19 + TypeScript 为主。

## 命令

```bash
cd frontend
bun install
bun run dev     # 开发
bun run build   # vite 打包 dist/，供 Wails 嵌入
```

后端 Go / Wails 绑定由 `wails3 generate bindings` 生成到 `frontend/bindings/andrew/`，前端统一经 `frontend/src/api/index.ts` 调用。
