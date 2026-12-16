# DSH 0.3.0-rc.2 · Edge 配对升级

[下载 0.4.2-dsh.13 预发布版](https://github.com/fengyuchang/dsh-edge-browser/releases/tag/v0.4.2-dsh.13) · [配对脚本](../scripts/pair-edge.ps1) · [返回](../README.md)

面向已有 BrowserSkill 0.4.2 / 协议 1.8 和 DSH 0.3.0-rc.2 的 Windows 用户。原生插件和扩展要一起更新。它们不取代启动器、内核或 bsk CLI。使用旧内核或需要原先一键安装包时，保留 [0.4.2-dsh.12](https://github.com/fengyuchang/dsh-edge-browser/releases/tag/v0.4.2-dsh.12)。

## 从已有安装升级

1. 等浏览任务结束，记录 Edge「扩展」页的解压目录，备份原生包和扩展目录，正常退出 DSH。用发布页提供的 SHA256SUMS 核对下载。不要把个人配对文件放到 Git 工作区。
2. 将 browser-skill-dsh-plugin-0.4.2-dsh.13.tgz 作为本地包安装到实际运行的 profile。包名仍为 @wxg-prc-cpg/browser-skill-dsh-plugin，不能同时再装一份上游通用包。使用能安装本地包的插件管理器，或在维护该 profile 的包管理器中固定此 tgz，不要全量升级依赖。已使用 file: 引用时，核对锁文件及实际安装目录的版本。
3. 把 dsh-edge-browser-extension.zip 解压到本机用户私有、非同步目录。升级原目录时，若已存在一对有效的 v1 文件，保留原文件并跳过生成步骤。首次安装或换目录时，须在扩展目录与实际 DSH_HOME 中同时存在一对匹配文件。旧配对不完整时，先把两边的旧文件移至私人备份目录再生成，不要混用。
4. 下载并检查 pair-edge.ps1。在 PowerShell 7 中指定含 manifest.json 的目录和实际 DSH_HOME（不是 profiles/tauri）。下方第一条只预检，第二条才创建文件。

~~~powershell
$ext = Read-Host '扩展目录'
$dsh = Read-Host 'DSH_HOME 目录'
.\pair-edge.ps1 -Extension $ext -DshHome $dsh
.\pair-edge.ps1 -Extension $ext -DshHome $dsh -Apply
~~~

端口默认 52819；端口占用时生成前可指定其他空闲的 -Port。脚本创建两份仅当前 Windows 用户可读写的 dsh-edge-pair-v1.json，不打印内容，不覆盖现有文件。不要发给他人或打进压缩包。扩展目录必须是可长期使用的安装副本，而非仓库、临时下载目录或目录链接。

5. 重新启动 DSH。在 edge://extensions 重新加载已有扩展；新目录则选择「加载解压缩的扩展」，避免同时启用两份。Edge 的上游版本仍为 0.4.2，定制版号在 manifest.json 的 version_name 中。
6. 查看内核日志：应有 6 个 bsk 工具和 paired endpoint ready，routes=3。用测试会话打开任务网页，以 Alt+Shift+A 试验标注。只有当前任务所属会话可以接收，普通网页不会获得访问权。未配对时不降级到匿名 HTTP。

## 设计与验证

- 浏览器与 bsk 的连接仍使用 52800。三个配对操作仅为标注上下文、标注提交、任务收尾回执；与启动器动态 Web 端口解耦。通信只使用 IPv4 回环、短时效随机数和 AES-GCM，保留原有会话归属与参数检查。未增加浏览器权限，未改 DSH 登录。
- 增加 0.3.0-rc.2 对等依赖范围、前端引导标识，降低空闲状态轮询频率。保留 .12 的任务窗口复用与人工接手。
- 仓库的预构建文件来自固定的 .12 构建增量。scripts/build-source.mjs 在固定上游源码构建后调用 scripts/adapt-dsh03.mjs，严格校验替换点；如上游产物漂移则停止，不猜测。source-build.json 记录实际构建输入和输出。npm test 使用临时配对与模拟处理器，不读取用户配对或发送聊天。
- 回退：退出 DSH，恢复旧原生包和对应扩展，重新加载扩展。配对文件仅在两端均已不用时移至私有备份。不要混用 .12 的固定端口客户端与 .13 的配对配置。

## English

This prerelease targets existing BrowserSkill 0.4.2 / protocol 1.8 on Windows with DSH 0.3.0-rc.2. Install the native tarball in the active profile and unpack the extension ZIP outside the repository. Check SHA256SUMS. Run pair-edge.ps1 as shown above with PowerShell 7, pointing at the extension directory and the actual DSH_HOME. The first command previews; the second creates a local user-only pair. Never publish or share those files. If already paired, keep both originals. Restart DSH, reload Edge and check for six tools and three paired routes. No Web login credentials are copied. Roll back both halves together.
