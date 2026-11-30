# Github-Operate

Git 图解实验室提供 Windows 桌面版和网页版。可以在虚拟仓库里练习 Git 命令、观察提交图，并用三个身份演练推送、冲突解决与 PR 审核。仓库另附用于 IDEA 练习的 Spring Boot 示例。

**v1.2.0 是首个正式版。** 可从 [GitHub Releases](https://github.com/zibuyu9190/Github-Operate/releases/latest) 下载 Windows 版，也可直接打开[网页版](https://zibuyu9190.github.io/Github-Operate/)。

## Windows 桌面版

适用于 Windows 10 / 11 x64（Intel、AMD）。软件随包附带运行时，可离线使用，无需预装 Git、Java、Node.js 或 PowerShell 7。

1.1.0 已在 Windows 10 22H2 x64 验证正式便携包的离线练习与更新提醒，并用独立安装标识验证跨版本下载、原目录升级、重启和卸载。正式快捷方式在 1.0.0 验收通过。Windows 11 x64 待实机验证。

| 使用方式 | 操作 |
| --- | --- |
| 安装 | 从 [GitHub Releases](https://github.com/zibuyu9190/Github-Operate/releases) 的对应版本下载 `GitPlayground-版本-win-x64-setup.exe`，按向导安装。以后从开始菜单或桌面的「Git 图解实验室（桌面版）」启动，在 Windows 的应用列表中卸载。 |
| 免安装 | 下载 `GitPlayground-版本-win-x64-portable.zip` 并完整解压，双击目录中的 `GitPlayground.exe`。分享时发送整个 ZIP，程序旁的资源文件也在包内。 |

关闭窗口即退出，下次打开从基础场景开始。需要留存练习记录时，关闭前点击「复制历史」或「复制全部角色」。点击手册中的官方文档链接会打开系统浏览器。当前安装包未签名，Windows 可能提示发布者未知。

在桌面版左上角打开 **Git命令实验室 → 检查更新**，也能在同一菜单看到当前版本号和安装类型。已安装 1.1.x 测试版的用户可以直接升级到正式版。1.1.3 的同一菜单叫「Git实验室」，1.1.2 叫「Git 图解实验室」。1.1.1 的入口在「命令手册」旁，1.1.0 的入口是「软件更新 → 检查更新…」。

- **安装版**发现新版后会询问是否下载。下载完成可以继续练习，等准备好后再打开左上角的应用菜单，选择「重启并更新」。重启会结束当前练习。
- **便携版**会提示下载同版本的 ZIP，在新目录完整解压后启动即可。
- **已安装 1.0.0 测试版**的用户请先结束本轮练习，手动运行一次正式版安装包。以后可从软件内升级。

### 从源码构建及验收

在 Windows x64 开发机安装与发布构建一致的 Node.js 26.13.1 LTS，在项目根目录运行以下 PowerShell 命令。首次安装依赖和打包需要联网。

```powershell
$validation = (New-Item -ItemType Directory -Force target/webui-validation).FullName
$env:TEMP = $env:TMP = $env:TMPDIR = $validation
$env:npm_config_cache = Join-Path $validation 'npm-cache'
$env:electron_config_cache = Join-Path $validation 'electron-cache'
$env:ELECTRON_BUILDER_CACHE = Join-Path $validation 'builder-cache'
npm ci
npm start            # 启动开发版，关闭窗口后继续
npm run dist:win     # 生成 target/windows/ 中的安装包和便携 ZIP
```

在未安装该产品的 Windows 测试账户中，从普通 PowerShell 终端运行 `npm run build:upgrade-fixture`，再运行 `pwsh -NoProfile -File ./desktop/verify-windows.ps1 -VerifyUpgrade`。脚本从本地更新源下载正式安装包，验证损坏下载被拒绝、重试、推迟重启、原目录升级、两个快捷方式及卸载，并实测正式 ZIP 的更新提醒和离线练习。Windows 10 和 Windows 11 可用同一命令分别验收。

开发机已有正式安装时，可在上述构建环境中运行 `pwsh -NoProfile -File ./desktop/verify-windows.ps1 -SideBySide`。此模式在 `target/webui-validation/` 内构建独立安装标识和进程名的两个测试版本，验证升级、重启与卸载。正式快捷方式的验收请使用干净账户。

### 在 GitHub 提供下载

1. 日常只需修改 `webui/`。每次推送到 `main` 都会运行 **Actions → 实验室双端构建**，也可手动运行。工作流执行网页回归和 Windows 成品测试，再从实际便携 ZIP 导出网页，与源码逐文件核对。可从 `GitPlayground-版本号` 构件取得该次测试包。
2. 正式发布时，用 `npm version 版本号 --no-git-tag-version` 同步两个 npm 清单并提交。为这次提交创建并推送匹配的版本标签，例如 `v1.1.0`。标签构建通过后，**Releases** 中会出现草稿。确认附件包含安装 EXE、便携 ZIP、`latest.yml`、安装包的 `.blockmap` 和网页 `.tar.gz`。
3. 将本次正式版设为 **Latest** 并点击 **Publish release**。桌面端从该版本取得更新，**发布正式版网页** 工作流从同一 Release 取出网页，校验附件后部署 Pages。Pages 部署成功后，在线网页与可下载的桌面版即为同一版。若部署失败，修正 Pages 配置后可手动重跑该工作流，重新部署当前 Latest。

若某个标签因构建工作流故障未生成草稿，可在 `main` 修复工作流后，手动运行「实验室双端构建」，在「恢复已有版本标签」中填入原标签，例如 `v1.1.3`。工作流检出该标签的原始源码，重新测试、打包并生成草稿。

## Git 图解实验室（独立网页）

日常使用桌面的 **Git 图解实验室** 快捷方式：双击会自动启动本地服务并打开 <http://127.0.0.1:17898/>，无需去项目目录寻找文件。重复双击会复用同版服务；发现旧版本时，在核对进程身份后自动更新服务，再打开网页。服务按需启动，不注册 Windows 登录启动任务。

启动需要 Windows 与 PowerShell 7，不需要 Java、Python、Node.js、npm 或网络。服务只监听 `127.0.0.1:17898`，仅提供 WebUI 静态资源，不读写真实 Git 仓库，也不连接 GitHub。双击 [`webui/index.html`](webui/index.html) 仍可直接离线打开。

### 后台服务管理

- 双击 [`停止Git图解实验室.cmd`](停止Git图解实验室.cmd) 停止后台服务；下次双击桌面快捷方式会重新启动。
- 服务以当前用户权限隐藏运行，日志位于 `target/webui-service/service.log`；也可使用根目录的 [`启动Git图解实验室.cmd`](启动Git图解实验室.cmd) 启动。
- 端口被其他程序占用时会明确报错，不会终止其他进程；停止操作会核对服务身份、可执行文件与参数。

在项目根目录的 PowerShell 7 中也可以执行：

```powershell
.\scripts\GitPlayground.ps1 -Action Shortcut    # 在新电脑创建或恢复桌面快捷方式
.\scripts\GitPlayground.ps1 -Action Start       # 启动并打开浏览器
.\scripts\GitPlayground.ps1 -Action Start -NoBrowser
.\scripts\GitPlayground.ps1 -Action Status
.\scripts\GitPlayground.ps1 -Action Stop
```

关闭浏览器不会停止后台服务。每个浏览器页面仍有各自独立的虚拟练习，服务不会保存练习状态；刷新会重新开始。

### GitHub Pages 在线 / 手机访问

在 GitHub 仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。`github-pages` 环境的部署来源可以限制为 `main`。公开正式 Release 后，工作流会在 `main` 上启动部署，从 Latest Release 获取与桌面包一起生成的网页。手动恢复部署时也选择 `main`。电脑和手机均可通过 Pages 地址直接练习，虚拟仓库在浏览器内存中运行。[Pages 工作流](.github/workflows/pages.yml)

- 九个练习场景：基础提交、分支与合并、合并冲突、变基、Reset 对比、远程协作、暂存与修订、摘取与救援、双人协作。
- 每个场景默认预设 `main` 和 `dev`：我的本地、共享远程及各身份的远程跟踪引用中，`dev` 分别指向各自 `main` 的初始提交。模拟协作者与合并负责人也预设本地 `dev`，三个身份均可直接 `git switch dev`，并已关联上游 `origin/dev`。基础场景中两条分支都从 C2 开始，当前仍为 main；其他场景保留原有当前分支和练习状态。预设分支不增加提交或命令记录，重置或刷新后恢复。
- 主提交图与放大图均从左到右展示历史：旧提交在左，新提交在右，分支上下展开，箭头仍指向父提交。画布随窗口和提交历史变化等比容纳整张图。点击“适应”或“适应画布”可用满可用空间，“默认”或“默认比例”恢复留边距的比例。缩放上限以整图可见为准，长历史可在放大图中查看。
- 原本可快进的历史使用 `merge --no-ff` 后，功能提交会单独展开到侧线，合并提交回到第一父提交所在的主线；嵌套合并也按拓扑展开。连线选路同时避开提交节点、引用标签及标签指针，并优先减少交叉。
- 默认打开的“基础提交”场景中，main 已有 C0 → C1 → C2 三次连续提交，分别初始化仓库、补充 README 提交练习步骤与远程同步说明。HEAD、main、origin/main 和虚拟远程 main 均从 C2 开始，工作区干净；预置历史不计作你完成了练习，继续编辑 hello.txt 并提交即可产生新节点。刷新页面或重置基础场景会恢复这条初始历史，其他场景保留各自的练习起点。
- 提交图上方的“参考答案与验收”可展开查看本关目标、逐条参考命令、文件编辑示例及预期结果。点击命令只填入输入框（双人协作场景中同时切换至对应操作身份）；右侧完成数量与下方验收条件随仓库及编辑草稿更新，完成后继续修改也可能回到待完成。
- 分支整合与远程协作可分别选 merge / rebase 方案；Reset 提供 soft / mixed / hard 三套答案；“暂存与修订”提供 `stash + amend` 与 `restore` 两套方案；“摘取与救援”提供 `cherry-pick` 与 `revert + reflog` 两套方案；“双人协作”演练协作者与本地并发推送冲突、fetch/pull 解决冲突并同步。切换参考方案只改变说明和验收标准，比较另一方案前可用“撤销命令”退回共同起点，或“重置场景”清空本轮验收记录。Reset 的 soft / mixed 完成时保留文件改动是预期结果。
- 冲突练习接受你认可的最终文本，会检查冲突标记、暂存结果与提交关系；自动验收不判断文字的业务含义。参考答案只针对内置练习目标，不等同于任意复杂仓库的正确性证明。
- 蓝色画布中的 C0、C1 等圆点代表模拟提交，箭头指向父提交；亮绿色 `main*` 等标签标出当前分支，HEAD 跟随该分支。虚线淡化节点表示失去引用的历史，紫色节点表示远程尚未下载的提交。
- 在文件区编辑并保存，然后输入 `git add hello.txt`、`git commit -m "第一次修改"`。三个区域分别展示 HEAD、暂存区及工作区内容，暂存后继续编辑不会改变已暂存快照。执行命令或切换文件时会自动保存当前编辑草稿。
- `git status` 按待提交（已暂存）、未暂存、未跟踪和未解决冲突分区，标明文件新增、修改或删除，并提示暂存、取消暂存与恢复工作区的方法。add 后继续编辑的文件会同时出现在已暂存和未暂存区；领先/落后只比较提交历史，即使都是 0，仍可能存在尚未提交的文件改动。三个身份的终端、文件区和命令推荐使用相同的状态规则，`rm --cached` 后保留在工作区的文件显示为暂存删除及未跟踪。
- 点击“重置场景”或再次选择当前场景后，可以用“撤销重置”恢复重置前的虚拟仓库、练习进度、草稿和命令历史，替换当前练习进度。只保留最近一次重置，撤销后即用完。切换到其他场景、刷新或关闭页面会清除这次撤销机会。
- 命令区的“撤销命令”是练习专用功能，可连续恢复最近 100 条命令执行前的完整练习：所有身份的提交、引用、文件、暂存区、冲突、stash、reflog、共享远程、提交编号、验收进度、草稿和命令历史一起恢复，已撤销的提交对象也会移除。例如执行 `git rebase main` 后撤销，即可从同一起点尝试 `git merge main`。各身份按实际执行顺序共用撤销栈，撤销时切回当时身份；各身份在终端执行的 Git 命令均记录，查看和失败命令也各算一步。快照在命令自动保存草稿前取得，撤销会替换此后所有身份的编辑及操作，输入框恢复执行前文本。重置场景会清空命令撤销栈，“撤销重置”可将其恢复；切换场景、刷新或关闭页面后清除。没有重做功能，不改变真实 Git 仓库。
- 冲突发生后，编辑工作区中的冲突标记，保存并 `git add`，然后使用对应的 `--continue`；`--abort` 恢复操作前状态。`add` 与真实 Git 一样会标记冲突已解决，即使文件中还留有标记，请自行检查。
- 文件区和命令区可同步切换“我的本地”“模拟协作者”和“合并负责人”。三个身份拥有独立的虚拟仓库，各自保留文件草稿、暂存区、HEAD、分支、标签、stash、reflog、上游配置、命令历史和待输入命令。工作区、提交图、放大图、仓库浏览、命令补全和推荐随当前身份切换。
- 三个身份支持下表列出的模拟命令，文件区与命令行操作方式完全一致。`commit` 保存暂存区的快照，`push` 发布分支的已提交历史。其他身份先 `fetch` 获取新的 `origin/*`，再合入自己选中的本地分支。
- 合并负责人可用来练习第三人集成。等另外两个身份发布功能分支后，切到「合并负责人」，先 `fetch`，再切到接收改动的分支并同步上游，然后合入功能分支并推送。推荐会标出当前合并目标和已获取但尚未合入的分支，点击推荐只填入命令。完整步骤见 [command.md](command.md) 的方案四。遇到冲突可在文件区解决并暂存，再执行 `git merge --continue`。原有“双人协作”练习仍由“我的本地”和“模拟协作者”完成验收。
- 文件区常驻状态跟随当前身份，显示仓库身份、当前分支、上游及领先或落后数量。使用 `git push -u origin feature` 可以在首次推送时关联上游。领先或落后数量依据当前身份最近一次同步的 `origin/*` 计算。分离 HEAD 或缺少跟踪对象时会明确提示。点击 Stash 按钮会在当前身份的终端填入 `git stash list`。
- 命令区下方的“远程同步状态”默认折叠，展开后按分支对比共享远程实际提交与当前身份保存的 `origin/*`，缺少或不同的跟踪记录标注“未同步”。切换身份会切换跟踪引用来源，不执行 fetch、pull 或 push；数据更新保留展开选择，刷新、重置或切换练习后恢复折叠。
- 非快进推送会被拒绝。先 `fetch` 查看远端状态，再按需用 `pull --no-rebase` 或 `pull --rebase` 整合。各身份均可在文件区查看冲突并选择版本。解决后用 `add` 暂存，再执行对应操作的 `--continue`，也可用 `--abort` 放弃该操作。cherry-pick 另支持 `--skip`。stash 冲突通过 `add` 标记解决，原 stash 记录会保留。刷新、重置或切换练习场景会恢复各仓库的初始状态。
- 场景开始时，协作者和合并负责人各自取得远程的起始快照，之后要用 `fetch` 获取新发布的远程分支。取得 `origin/dev` 等远程跟踪分支后，可用 `git switch <分支>` 创建并切换到同名本地分支，同时关联上游；遇到会覆盖未提交改动的切换时，可先 commit 或 stash。
- 点击提交节点更新下方详情标题，详情默认折叠，点击标题后展开；手动展开或收起后，切换节点及刷新内容保留该选择，重新打开大图或重置场景后恢复折叠。展开后采用 GitHub 风格统一差异表：分别显示旧行号、新行号、变化符号和内容，绿色 `+` 为新增、红色 `−` 为删除、白色为未修改上下文；改动前后各保留 3 行，相邻片段合并，远距离改动分段显示，末尾没有换行时明确标注。文件标明新增、修改或删除；合并提交对比第一父提交，初始提交对比空仓库。完整文件快照可展开查看，主图、放大图和仓库浏览中的提交详情共用同一展示。“重播变化”先保持变化前的提交图 2.5 秒，再显示结果并立即结束回放，不增加结果停留；按钮不标注时长，等待期间可点击停止。图形切换使用正常动画速度，只回放图形提示，不会重复执行命令或回退文件。减少动画偏好关闭切换动画与文件高亮，仍保留变化前 2.5 秒观察时间。重播期间执行新命令、切换身份、打开大图或仓库浏览、重置/切换场景会取消回放并恢复当前真实视图。支持命令历史上下键、节点键盘访问、窄屏布局及系统减少动画偏好。更新网页代码后需刷新或重新打开页面加载新版；刷新会清空本轮虚拟练习。
- 点击提交图或图上方“放大查看”可弹出大图，支持缩放、查看节点快照，按 Esc、点击遮罩或“关闭”返回。返回时恢复主画布的缩放设置并保留编辑草稿，打开大图不会执行 Git 命令。
- 顶部“仓库浏览”按当前身份显示已提交文件。每个身份首次打开时展示当前本地分支或分离 HEAD 的快照。可以切换共享远程、该身份的本地仓库或远程跟踪引用，逐层浏览目录，并查看文件内容、行号与大小。README 以纯文本预览。查看文件和切换身份只读取仓库状态。关闭、重开及切换身份时，各身份保留自己的浏览来源、分支和位置。刷新、重置或切换场景后恢复默认。
- 仓库列表逐行显示文件或目录的最近提交说明、C 编号与提交时间；目录按内部文件的变化追溯，切换分支或查看来源后重新计算。合并结果与某个父提交内容相同的路径继续沿该父提交查找，独立解决的内容归于合并提交；因此不会把全部文件一律标成分支最新提交。点击说明或编号可在弹窗内查看该提交的新增/删除行与完整快照，文件内容页也提供最近提交入口。时间是模拟提交在本页面创建的实际时间（不是推送时间），旧对象缺少时间或历史时明确提示；浏览操作不会同步远程或修改仓库。
- 命令行支持命令、选项、文件名、分支和提交引用补全。输入时按 `Tab` 填入首个候选，或用 `↑ ↓` 选择后按 `Enter` 确认，再按 `Enter` 执行；`Esc` 关闭候选，`Ctrl+Space` 手动唤出。候选关闭时 `↑ ↓` 仍浏览历史命令，中文输入法选字期间不会触发补全。
- 命令窗口的“复制历史”按钮复制当前身份的执行记录。“复制全部角色”按身份按钮从左到右分组，依次复制我的本地、协作者本地和合并负责人的记录，各组保留原执行顺序和全局编号。复制包含命令、分支、时间和执行结果，也包含失败命令及标注的平台操作。命令窗口最多显示 80 条，复制仍可获取完整记录。切换场景、重置、刷新或关闭页面会清空各身份的日志、上下键历史和待输入命令，撤销重置可以恢复。历史仅保存在当前页面内存。复制成功时显示数量，浏览器拒绝复制时会提示。
- “接下来可以试试”会根据工作区、暂存区、冲突与远程状态推荐下一步，并说明原因。点击只填入命令；提交说明可直接修改，命令始终由你确认执行。

### PR 审核练习

顶部“代码仓库”整合了代码浏览与贴近企业 GitLab MR（合并请求 / GitHub PR）的离线平台流程，弹窗内通过 `〈〉 代码` 与 `⑂ 合并请求` 页签切换，并复用现有三个身份：作者推送功能分支，其他身份审核，合并负责人执行平台合并。无需额外账号，每个身份仍有自己的本地仓库。

1. 从 `dev` 创建功能分支，编辑、暂存、提交，然后 `git push -u origin <分支>`。
2. 打开顶部“代码仓库”：在 `〈〉 代码` 页若检测到远程分支有待合并提交，可直接点横幅中的“发起合并请求”，或切换到 `⑂ 合并请求` 页签点击“新建合并请求”。选择已推送的来源与目标分支，下方实时预览提交列表、增删行数和差异内容；填写标题、说明与验证记录，指派审核人，并按需勾选草稿、合并后自动删除来源分支或默认压缩提交。未提交或未推送的改动不进入合并请求。
3. 切换到另一身份。可在“概览”的合并检查清单直接快捷批准或跳转“文件变化”；在“文件变化”中点差异行旁的 `+` 发起行内讨论，或点“审核改动”提交“批准改动”“要求修改”或“仅评论”。右侧边栏实时展示发起人、审核人审批状态（作者和负责人可随时调整）与变更统计。作者在“概览”查看意见、回复讨论，补交代码后由原审核人重新审核。
4. 参与者都可在“流水线”页查看两项独立检查状态（自动预合并与冲突标记、手动模拟业务测试，均须通过才满足合并门禁）。由合并负责人运行模拟检查并录入业务测试结果。回到“概览”，待合并检查清单全部满足后由合并负责人选择合并方式并合并（可同步自动清理远程来源分支）。合并只移动共享远程的目标分支，各本地仓库须各自 `fetch` 并同步。

本练习采用严格门禁：作者不能自批；至少一位其他身份批准；来源新推送永久废弃旧批准；“要求修改”必须由原审核人重新批准解除；全部讨论须解决；功能分支须包含最新目标提交；检查绑定来源与目标的精确版本，任一更新均须重跑。发生冲突时回到作者仓库，获取最新目标、合并并解决冲突，再推送和重审。变基合并仅支持普通提交，含合并提交时可使用另外两种方式。

PR 的文件变化对比来源与共同祖先，普通提交详情仍对比真实第一父提交。通过本地命令合入目标的 PR 会标为“通过其他路径合入”，保留合入前的审核范围供复查；已合入的关闭 PR 不能重开，继续开发应创建新分支。弹窗支持鼠标滚轮，顶栏保留身份切换和撤销；撤销前会显示具体操作和是否关闭窗口。保护设置记录为平台级操作，创建 PR 使用实际新编号；评论和模拟检查不会替换提交图的上一条重播记录。

“合并与冲突标记”检查实际使用虚拟仓库引擎预合并并检查残留标记；“模拟业务测试”由你填写验证记录并选择通过或失败，用来体验等待、失败、重跑和门禁，**不会运行真实构建、单元测试或网络 CI**。结束的检查不能覆盖结果，重跑产生新运行记录。

合并负责人可勾选“保护 main / dev”，禁止所有身份直接向这两个分支推送改动，必须通过 PR；默认关闭，便于继续原有命令练习。PR 合并本身始终执行上述门禁。创建、审核、讨论、检查、保护设置及合并均记入对应身份的历史，标为“平台操作”，并与 Git 命令共用最近 100 步的撤销栈。查看 PR 和切换身份不产生执行记录；不同身份、不同 PR 的未发送意见分别保存。重置清空 PR 与保护设置，撤销重置可恢复，刷新或切换场景后清空。

更新网页后，重新双击桌面快捷方式即可自动更新旧版本服务的资源路由，再刷新或重新打开网页。服务更新不会主动刷新已有页面；请先复制需要保留的练习历史，页面刷新会清空当前练习。若 PR 脚本加载失败，页面会提示并保留普通 Git 练习，不再显示空白工作台。

### 支持的命令

命令可带 `git` 前缀；含空格的文件名和说明需要加引号。页面的“命令手册”包含可点击示例，以及标记为“仅供参考”的真实终端命令；参考项不会填入或执行，不代表模拟器支持其参数。

手册中的“复合操作”标记概括单条 Git 命令包含的步骤，点击展开可查看前提、停止条件与官方文档；搜索“复合”可找到全部标注。例如 `pull --no-rebase` 为 fetch → merge，`pull --rebase` 为 fetch → rebase，`merge --continue` 检查合并状态后完成 commit，`switch -c` 创建并切换分支，`commit -am` 暂存已跟踪文件改动后提交，`stash pop` 恢复成功后移除记录，`push -u` 推送并设置上游；还标注了普通 merge、rebase、cherry-pick、revert、stash push、rm、mv 及参考命令 clone、fetch --prune。箭头是教学概括，受参数和仓库状态影响；本练习普通 pull 使用 merge，真实 Git 还取决于配置和版本。“终端组合”标记表示用 `&&` 连写多条命令，与单条 Git 命令的内部步骤不同。

命令手册顶部可模糊搜索全部分类中的命令、参数、中文说明和组合流程，例如 `rebase`、`--hard`、`取消暂存`。支持命令片段、按顺序省略字符，以及英文长词的一个错字或相邻字母颠倒（如 `rbase`、`swtch`、`rebsae`）；多个关键词用空格分隔，同时匹配，不区分英文大小写。搜索结果仍可点击填入命令。点击“清空”或在搜索框按 Esc 恢复原来的浏览分类；搜索框为空时 Esc 关闭手册。

手册还包含 `git switch -c <your-branch-name>`、restore、stash、show 等命令模板，以及提交并推送、首次发布新分支、更新主分支、取消全部暂存、合并分支后清理、冲突处理和临时保存切换等流程。尖括号中的内容是待替换的占位符；点击模板会填入有效示例并选中待修改内容。含 `&&` 的整行命令用于 PowerShell 7、Git Bash 等真实终端，网页中可点击流程下的分步按钮逐条练习；不会自动执行组合命令。冲突流程按当前操作选择合并或变基对应的卡片。

| 类别 | 支持写法 |
| --- | --- |
| 查看 | `status [-s \| --short]`；`log [--oneline] [--graph] [--all] [-n <数量> \| -<数量>]`；`diff [--cached \| --staged]`；`show [提交引用]`；`reflog [--oneline]` |
| 暂存、提交 | `add <文件…>`、`add .`、`add -A/--all`、`add -u/--update [文件…]`；`commit [-a] -m "说明"`、`commit -am "说明"`；`commit --amend -m "说明"`、`commit --amend --no-edit`（可加 `-a`） |
| 取消暂存、恢复 | `restore [--source=<引用> \| -s <引用>] [--staged] <文件…>`、`restore [--source=<引用>] [--staged] .`（默认从暂存区恢复工作区，`--staged` 默认从 HEAD 恢复暂存区） |
| 临时保存 | `stash`、`stash push [-u] [-m "说明"]`；`stash list`；`stash pop/apply/drop [stash@{n}]`（省略时最近一份）；`stash clear` |
| 文件 | `rm [--cached] <文件…>`；`mv <原文件> <新文件>`（仅明确文件路径） |
| 分支 | `branch [-a \| -r] [-vv]`、`branch <名称> [引用]`、`branch -m [旧名] <新名>`、`branch (-d \| -D) <名称>`；`switch <分支>`、`switch -c <名称> [起点]`；`checkout <分支或提交>`、`checkout -b <名称> [起点]`；两者均支持 `-` 和 `--detach [引用]` |
| checkout 恢复文件 | `checkout -- <文件…>`（暂存区到工作区）；`checkout <引用> -- <文件…>`（该提交到暂存区及工作区）；均支持 `.` |
| 合并、变基 | `merge [--no-ff \| --ff-only \| --squash] [-m "说明"] <引用>`；`rebase <引用>`；两者均支持 `--continue`、`--abort` |
| 摘取提交 | `cherry-pick <普通提交…>`（明确列出的顺序）；`cherry-pick --continue`、`--skip`、`--abort` |
| 本地标签 | `tag`、`tag -l`；`tag <名称> [引用]`；`tag -a <名称> [引用] -m "说明"`；`tag -d <名称>` |
| 撤回 | `reset [--soft或--mixed或--hard] [提交]`（默认 mixed、HEAD）；`revert <普通提交>`、`revert --continue`、`revert --abort` |
| 虚拟远程 | `remote [-v]`（仅展示虚拟 origin，无真实地址）；`fetch [--prune \| -p] [origin]`；`pull [--rebase \| --no-rebase \| --ff-only] [origin [分支]]`；`push [--force-with-lease] [origin [分支]]`、`push (-u \| --set-upstream) origin <分支>`、`push origin (--delete \| -d) <分支>` |

引用支持本地分支、本地标签、`origin/<分支>`、C 编号、唯一的 4–7 位模拟短 ID、`HEAD`、`HEAD~n`、`HEAD^`、指定父提交的 `HEAD^2` 和本次会话的 `HEAD@{n}`。C 编号及短 ID 都不是实际 Git 对象哈希。图中保留失去引用的对象供教学比较，`log --all` 只列出本地引用（含标签）可达的历史；文本 `--graph` 以父提交列表表达拓扑，完整连线以画布为准。

`checkout main` 与 `switch main` 都切换分支，`checkout -b feature` 与 `switch -c feature` 都创建并切换（均可在末尾指定起点引用，例如 `git switch -c feature origin/dev`）。checkout 还兼有恢复文件的用途，`checkout -- hello.txt` 对应 `restore hello.txt`；不能将所有 checkout 都直接换成 switch。switch 支持显式 `--detach` 查看提交。`checkout HEAD -- hello.txt` 同时覆盖该文件的暂存区和工作区，与默认 restore 的来源、目标不同。

手册还列出 init、clone、作者配置、远程地址配置、推送标签、文件历史、提交间 diff、cherry、blame、交互式 rebase、clean 预览和忽略规则检查。这些为真实终端参考，附官方链接；模拟器不执行。

### 教学边界与验证

只支持普通文本，每个文件最多 300 行、20000 个字符。merge、rebase、revert、cherry-pick、pull 开始前要求工作区和暂存区干净，这是本教学版的支持边界。暂不支持二进制、重命名检测、文件/目录合并冲突、多个最佳合并基点、交互式 rebase、重放或摘取合并提交、撤回合并提交、裸 `--force` 推送及未列出的其他参数；`push --force-with-lease` 须满足本地跟踪引用与共享远程一致且仍受分支保护约束；未知写法会明确提示，不会伪造成功。仅在当前页面内保留状态，无账号或持久化。

restore 支持明确文件名与 `.`，以及 `--source=<引用>` / `-s <引用>` 与 `--staged`，不支持目录路径匹配、`--worktree` 或在未解决冲突时恢复文件。`restore --staged` 保留工作区；普通 restore 从暂存区恢复，不从 HEAD 恢复。`show` 对普通提交显示与父提交的差异，根提交与空快照比较；合并提交按教学方式分别与每个父提交比较。

stash 默认保存已跟踪改动，`-u` 包含未跟踪文件。教学版使用独立快照栈保存，不在提交图中模拟 stash 的内部提交结构，不支持 `--index`。pop/apply 可指定 `stash@{n}`，恢复前要求已跟踪文件与暂存区干净，遇到文件覆盖或目录冲突会整体拒绝。pop 成功后移除指定记录，apply 保留记录；普通修改需重新 add，已跟踪的新增文件恢复到暂存区；冲突时均保留记录，编辑后 add 标记全部解决，即可正常提交，无需 `--continue`。drop 删除指定记录，clear 清空全部记录，均不改变文件。冲突中可用 `git reset --hard HEAD` 放弃恢复：暂存区和已跟踪文件回到 HEAD，会丢弃这些文件的全部未提交改动，包括冲突发生后编辑的其他已跟踪文件；原 stash 记录仍保留。stash 随刷新或场景重置清空。

cherry-pick 应用指定提交相对父提交的改动，生成新的普通提交，来源分支不移动。支持明确列出的多个提交，不支持修订范围、`-m` 主线选择、`--no-commit`。冲突后编辑、add，再 `--continue`；`--skip` 丢弃当前解决结果并继续下一项，`--abort` 恢复整批开始前的位置和文件。重复补丁或解决后没有改动时暂停，需要 skip 或 abort，不创建空提交。可在“分支与合并”场景单独练习摘取，但它不等同于该关 merge/rebase 路线的验收。

`commit -a/-am` 只自动暂存已跟踪文件，未跟踪文件仍须 add。amend 用暂存区内容及原父提交生成新提交，原 ID 仍保留供观察。标签固定指向提交，在图中显示 `tag:`；注解仅存为教学元数据，不模拟独立 tag 对象、签名或标签同步。分支和标签重名时教学版优先解析分支，建议使用不同名称。

reflog 是本次页面会话中每条命令最终 HEAD 位置的教学记录，批量 cherry-pick 和 rebase 的内部移动不逐步记录，也不模拟真实 Git 的磁盘日志、过期和回收。可先 reflog，再 `branch rescue HEAD@{n}` 保存旧位置；编号随新记录变化，刷新或切换场景清空。

在项目根目录使用 Node.js 22 或更新版本运行独立网页测试：

```powershell
node --test webui/tests/*.test.cjs
```

真实 Git 对照测试还需要本机 `git` 命令；仅在 `target/webui-validation/` 中创建并清理独立临时仓库与本地裸仓库，比较文件、暂存区、引用和父子拓扑，不连接网络，也不修改开发仓库。网页本身不需要 Node.js 或 Git。

浏览器冒烟测试使用开发用的 Playwright 和本机 Chrome 或 Edge。在 PowerShell 7 中执行以下命令，浏览器可执行文件路径按本机安装位置填写。测试通过 `file://` 打开离线页面。

```powershell
$validation = Join-Path $PWD 'target/webui-validation'
New-Item -ItemType Directory -Path $validation -Force | Out-Null
$env:TEMP = $validation
$env:TMP = $validation
$env:TMPDIR = $validation
npm install --ignore-scripts --prefix (Join-Path $validation 'browser-tools') --cache (Join-Path $validation 'npm-cache') playwright
$env:NODE_PATH = Join-Path $validation 'browser-tools/node_modules'
$env:GIT_PLAYGROUND_CHROMIUM = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node --test webui/tests/browser-smoke.cjs
node --test webui/tests/command-undo-smoke.cjs
node --test webui/tests/pull-requests-smoke.cjs
node --test webui/tests/startup-smoke.cjs
```

Windows 上可执行 `node --test webui/tests/service-smoke.cjs`。该测试需 PowerShell 7，在验证目录复制静态页面和服务脚本，使用独立的回环端口验证启动、复用、并发请求和停止。

命令语义参考 Git 官方的 [merge](https://git-scm.com/docs/git-merge)、[rebase](https://git-scm.com/docs/git-rebase)、[reset](https://git-scm.com/docs/git-reset)、[revert](https://git-scm.com/docs/git-revert)、[push](https://git-scm.com/docs/git-push)、[restore](https://git-scm.com/docs/git-restore)、[stash](https://git-scm.com/docs/git-stash)、[show](https://git-scm.com/docs/git-show)、[branch](https://git-scm.com/docs/git-branch)、[remote](https://git-scm.com/docs/git-remote)、[cherry-pick](https://git-scm.com/docs/git-cherry-pick)、[checkout](https://git-scm.com/docs/git-checkout)、[switch](https://git-scm.com/docs/git-switch)、[commit](https://git-scm.com/docs/git-commit)、[rm](https://git-scm.com/docs/git-rm)、[mv](https://git-scm.com/docs/git-mv)、[tag](https://git-scm.com/docs/git-tag) 和 [reflog](https://git-scm.com/docs/git-reflog) 说明。

## 环境

- Java 21
- Spring Boot 4.1.1
- Maven Wrapper 3.9.16（已包含，无需额外安装 Maven）
- 无数据库及其他外部服务依赖

## 在 IDEA 中打开

1. 使用 **File → Open** 选择项目目录或 `pom.xml`，作为 Maven 项目导入。
2. 将 Project SDK 和 Maven Runner 的 JRE 设置为 JDK 21，等待依赖下载完成。
3. 运行 `com.example.githuboperate.GithubOperateApplication` 的 `main` 方法。
4. 打开 <http://localhost:8080/api/greeting>，预期返回：

```json
{"message":"欢迎学习 Git 分支合并！"}
```

也可以在 Windows Terminal 的 PowerShell 中从项目根目录运行：

```powershell
.\mvnw.cmd spring-boot:run
```

按 `Ctrl+C` 停止服务。默认端口为 8080。

## 验证

```powershell
.\mvnw.cmd verify
```

此命令执行编译、接口测试和可执行 JAR 打包；测试使用模拟 Web 环境，不占用 8080 端口。

## Git 与 GitHub

- 主分支：`main`。
- GitHub 仓库：[zibuyu9190/Github-Operate](https://github.com/zibuyu9190/Github-Operate)。
- `target/`、IDEA 配置和编译产物不纳入版本管理。
- 后续从相同的初始提交创建 `A`、`B` 分支：我在 `A` 开发，你在 `B` 开发，再由你在 IDEA 中练习合并和解决冲突。

Git 记录本地提交与合并，GitHub 托管推送后的提交。Push 负责上传提交；合并与冲突处理在整合分支时完成。
