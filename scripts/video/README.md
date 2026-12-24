# 内容开发 · 视频精细拉片

正式站的「本机精细拉片」面向工作区所有者。Mac 端需先启动本目录的服务并登录 Codex。其他编辑者仍可选择云端处理。浏览器通过 127.0.0.1 发送本地文件，原始视频不经过 Vercel 视频上传接口。链接素材仍由工作台的链接读取接口获取。抽帧、语音识别和声学事件分析在本机执行。拼图和转写经只读 Codex 模型处理，结果由浏览器保存至工作台并导出可编辑 Word。

## 在 Mac 上配置

1. 创建仓库以外的私有工作目录。在该目录创建 Python 3.12 虚拟环境，安装本目录 requirements.txt。安装 Codex 并登录，必要时用 DRAMA_CODEX_BIN 指定可执行文件。
2. 将工作区 UUID 放在工作目录的 workspace 文件。DRAMA_CONFIG 指向包含 SUPABASE_SERVICE_ROLE_KEY 的本机服务端配置文件，默认使用 ~/workbench/.env.local。不要复制到网页、日志或仓库。
3. 在工作目录的 whisper 子目录放置 Systran/faster-whisper-base 的 CTranslate2 模型、词表与 tokenizer。将 zeropointnine/yamnet-onnx 发行的 yamnet.onnx 和 yamnet_class_map.csv 放在工作目录。用虚拟环境的 python 从工作目录启动本仓库 scripts/video/serve.py。保持终端和浏览器打开。
4. 在正式站创建短剧视频项目，打开「素材成稿」，选择视频与集号。选择本机精细拉片并开始。断网后在同一版项目中选择同一文件和集号，可以取回已处理的结果。不要在服务运行中变更工作目录。

服务绑定回环地址和正式站来源，另校验工作区、项目、版本、集号、文件摘要及短时签名。它只接收原片，不能传入本机路径或剧本。一次只处理一集。原片副本解码后移除，成功后清理抽帧。转写、模型底稿和错误日志属于私密资料，仅保留在本机 jobs 目录。重启服务时清理超过一天的任务目录。可用 python -m unittest discover -s scripts/video 检查分场组装。

语音模型的时间、音高和声响分类均为估计。字幕和语音识别可能同时有误。检查校注并对照原片后再决定是否转交下游。
