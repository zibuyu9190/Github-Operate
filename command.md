# Git 图解实验室协作练习命令

> 当前实验室已在三个身份和共享远程预设 `dev`。复练下列历史清单时，把 `git switch -c dev` 换成 `git switch dev`；紧随其后的 `git push -u origin dev` 可省略，保留执行也不会新增提交。

## 方案一 · 两人各自合入自己的功能分支

这份清单按“基础提交”场景中的实际执行顺序整理。原日志有 33 条记录，其中 32 条成功、1 条失败。修正后共 32 条命令，由“我的本地”执行 17 条，“协作者本地”执行 15 条。

原第 10 条 `git push` 失败，因为 `feature-order` 尚未设置上游。原第 11 条 `git push -u origin feature-order` 已成功发布分支并设置上游。下表保留这条成功命令，去掉失败的尝试后重新编号。

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 1 | 我的本地 | `git switch -c dev` |
| 2 | 我的本地 | `git push -u origin dev` |
| 3 | 我的本地 | `git switch -c feature-order` |
| 4 | 我的本地 | `git add aaa.txt` |
| 5 | 我的本地 | `git commit -m "order 订单新增"` |
| 6 | 我的本地 | `git add bbb.txt` |
| 7 | 我的本地 | `git commit -m "order 订单删除"` |
| 8 | 我的本地 | `git add bbb.txt ccc.txt` |
| 9 | 我的本地 | `git commit -m "order 订单合并"` |
| 10 | 我的本地 | `git push -u origin feature-order` |
| 11 | 协作者本地 | `git fetch origin` |
| 12 | 协作者本地 | `git switch dev` |
| 13 | 协作者本地 | `git switch -c feature-cart` |
| 14 | 协作者本地 | `git add cart.txt` |
| 15 | 协作者本地 | `git commit -m "cart 购物车生成"` |
| 16 | 协作者本地 | `git add node.txt` |
| 17 | 协作者本地 | `git commit -m "cart 购物车删除"` |
| 18 | 协作者本地 | `git add test.md` |
| 19 | 协作者本地 | `git commit -m "cart 购物车合并"` |
| 20 | 协作者本地 | `git push -u origin feature-cart` |
| 21 | 我的本地 | `git fetch origin` |
| 22 | 我的本地 | `git switch dev` |
| 23 | 我的本地 | `git merge origin/dev` |
| 24 | 我的本地 | `git merge feature-order` |
| 25 | 我的本地 | `git push` |
| 26 | 协作者本地 | `git fetch origin` |
| 27 | 协作者本地 | `git switch dev` |
| 28 | 协作者本地 | `git merge origin/dev` |
| 29 | 协作者本地 | `git merge feature-cart` |
| 30 | 协作者本地 | `git push` |
| 31 | 我的本地 | `git fetch origin` |
| 32 | 我的本地 | `git merge origin/dev` |

复练时，先用对应身份准备各次提交涉及的文件改动，再执行 `git add`。本轮练习结束后，双方的本地 `dev` 和共享远程 `dev` 都指向包含订单和购物车改动的 `C9`。

## 方案二 · 我的本地合入两个功能分支

从“基础提交”的初始状态开始。两人都从 `dev` 创建自己的功能分支。等 `feature-order` 和 `feature-cart` 都推送成功后，由“我的本地”统一合入 `dev` 并推送。每次 `git add` 前，先用对应身份准备表中的文件改动。

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 1 | 我的本地 | `git switch -c dev` |
| 2 | 我的本地 | `git push -u origin dev` |
| 3 | 我的本地 | `git switch -c feature-order` |
| 4 | 我的本地 | `git add aaa.txt` |
| 5 | 我的本地 | `git commit -m "order 订单生成"` |
| 6 | 我的本地 | `git add bbb.txt` |
| 7 | 我的本地 | `git commit -m "order 订单提交"` |
| 8 | 我的本地 | `git push -u origin feature-order` |
| 9 | 协作者本地 | `git fetch origin` |
| 10 | 协作者本地 | `git switch dev` |
| 11 | 协作者本地 | `git switch -c feature-cart` |
| 12 | 协作者本地 | `git add cart.md` |
| 13 | 协作者本地 | `git commit -m "cart 购物车生成"` |
| 14 | 协作者本地 | `git add one.txt` |
| 15 | 协作者本地 | `git commit -m "cart 购物车合并"` |
| 16 | 协作者本地 | `git push -u origin feature-cart` |
| 17 | 我的本地 | `git fetch origin` |
| 18 | 我的本地 | `git switch dev` |
| 19 | 我的本地 | `git merge origin/dev` |
| 20 | 我的本地 | `git merge origin/feature-order` |
| 21 | 我的本地 | `git merge origin/feature-cart` |
| 22 | 我的本地 | `git push` |

第 17 步获取最新的 `origin/dev` 和两条远程功能分支。第 19 步把共享远程已有的进度合入本地 `dev`。如果两者已经指向同一个提交，会提示 `Already up to date.`。随后按顺序合入订单和购物车。由于第 2 步已设置 `dev` 的上游，第 22 步直接使用 `git push` 即可。

### 协作者同步合并结果（按需）

第 22 步成功后，共享远程 `dev` 已包含两个功能。协作者如果要基于这个版本继续开发，可以执行以下三步。如果刚刚已经 `fetch` 到合并结果，直接从第 24 步开始。

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 23 | 协作者本地 | `git fetch origin` |
| 24 | 协作者本地 | `git switch dev` |
| 25 | 协作者本地 | `git merge origin/dev` |

协作者完成第 23–25 步后，双方的本地 `dev` 和共享远程 `dev` 都指向 `C7`。

## 方案三 · 协作者合入两个功能分支

从“基础提交”的初始状态开始。两人分别从 `dev` 创建并推送各自的功能分支，由“协作者本地”先合入购物车、再合入订单，最后统一推送 `dev`。每次 `git add` 前，先用对应身份准备相应的文件改动。

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 1 | 我的本地 | `git switch -c dev` |
| 2 | 我的本地 | `git push -u origin dev` |
| 3 | 我的本地 | `git switch -c feature-order` |
| 4 | 我的本地 | `git add aaa.txt` |
| 5 | 我的本地 | `git commit -m "order 订单新建"` |
| 6 | 我的本地 | `git add bbb.txt` |
| 7 | 我的本地 | `git commit -m "order 订单合并"` |
| 8 | 我的本地 | `git push -u origin feature-order` |
| 9 | 协作者本地 | `git fetch origin` |
| 10 | 协作者本地 | `git switch dev` |
| 11 | 协作者本地 | `git switch -c feature-cart` |
| 12 | 协作者本地 | `git add cart.md` |
| 13 | 协作者本地 | `git commit -m "cart 购物车文档开发"` |
| 14 | 协作者本地 | `git add one.txt` |
| 15 | 协作者本地 | `git commit -m "cart 购物车合并"` |
| 16 | 协作者本地 | `git add nodes.java` |
| 17 | 协作者本地 | `git commit -m "cart 购物车删除"` |
| 18 | 协作者本地 | `git push -u origin feature-cart` |
| 19 | 协作者本地 | `git fetch origin` |
| 20 | 协作者本地 | `git switch dev` |
| 21 | 协作者本地 | `git merge origin/dev` |
| 22 | 协作者本地 | `git merge origin/feature-cart` |
| 23 | 协作者本地 | `git merge origin/feature-order` |
| 24 | 协作者本地 | `git push` |
| 25 | 我的本地 | `git fetch origin` |
| 26 | 我的本地 | `git switch dev` |
| 27 | 我的本地 | `git merge origin/dev` |

第 9 步获取 `origin/dev`，供协作者建立本地 `dev`。第 19–21 步先获取最新远程状态，再切到 `dev` 并合入 `origin/dev`，然后才合入两个功能分支。

第 24 步结束后，共享远程 `dev` 已包含两个功能。第 25–27 步把「我的本地」也同步到合并结果。第 26 步先切到 `dev`，使最后一次合并更新本地 `dev`。按本轮提交顺序，完成后双方的本地 `dev` 和共享远程 `dev` 都指向 `C8`。

## 方案四 · 合并负责人统一合入两个功能分支

从“基础提交”的初始状态开始。“我的本地”开发订单，“协作者本地”开发购物车，两人从同一个 `dev` 基线创建并推送各自的功能分支，随后由“合并负责人”统一合入 `dev`。每次执行 `git add` 前，先用对应身份创建或编辑表中指定的文件。

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 1 | 我的本地 | `git switch -c dev` |
| 2 | 我的本地 | `git push -u origin dev` |
| 3 | 我的本地 | `git switch -c feature-order` |
| 4 | 我的本地 | `git add aaa.txt` |
| 5 | 我的本地 | `git commit -m "order 订单生成"` |
| 6 | 我的本地 | `git push -u origin feature-order` |
| 7 | 协作者本地 | `git fetch origin` |
| 8 | 协作者本地 | `git switch dev` |
| 9 | 协作者本地 | `git switch -c feature-cart` |
| 10 | 协作者本地 | `git add cart.md` |
| 11 | 协作者本地 | `git commit -m "cart 购物车生成"` |
| 12 | 协作者本地 | `git add one.txt` |
| 13 | 协作者本地 | `git commit -m "cart 购物车删除"` |
| 14 | 协作者本地 | `git push -u origin feature-cart` |
| 15 | 合并负责人 | `git fetch origin` |
| 16 | 合并负责人 | `git switch dev` |
| 17 | 合并负责人 | `git merge origin/dev` |
| 18 | 合并负责人 | `git merge --no-ff origin/feature-order` |
| 19 | 合并负责人 | `git merge --no-ff origin/feature-cart` |
| 20 | 合并负责人 | `git push` |

等两条功能分支都发布后，再切换到“合并负责人”。第 15 步获取 `origin/dev` 和两条功能分支的跟踪引用，第 16–17 步切到本地 `dev` 并同步已有进度。本轮两者都在 `C2`，第 17 步会提示 `Already up to date.`。

第 18 步用 `--no-ff` 合入订单分支，即使可以从 `C2` 快进到 `C3`，也会创建独立的合并提交 `C6`。第 19 步继续沿用 `--no-ff` 保持合入功能分支的统一习惯（此时 `dev` 与购物车分支已分叉，写不写 `--no-ff` 都会创建合并提交 `C7`）。第 20 步将包含两个功能的 `dev` 推送到共享远程。

### 两个开发身份同步合并结果（按需）

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 21 | 我的本地 | `git fetch origin` |
| 22 | 我的本地 | `git switch dev` |
| 23 | 我的本地 | `git merge origin/dev` |
| 24 | 协作者本地 | `git fetch origin` |
| 25 | 协作者本地 | `git switch dev` |
| 26 | 协作者本地 | `git merge origin/dev` |

第 20 步完成后，合并负责人的本地 `dev` 和共享远程 `dev` 都指向 `C7`。第 23、26 步分别把两位开发者的本地 `dev` 从 `C2` 快进到 `C7`。确认本地 `dev` 已同步后，两位开发者还可按需清理已合入的本地功能分支（“我的本地”执行 `git branch -d feature-order`，“协作者本地”执行 `git branch -d feature-cart`；真实远程仓库可用 `git push origin --delete <分支名>` 清理远程分支）。

## 方案五 · 开发者各自同步 + 合并负责人统一合入（方案一 + 方案四结合）

从“基础提交”的初始状态开始，模拟真实团队开启分支保护并走 PR / MR 的标准协作流程（第 1–2 步属于初始化 `dev` 的例外；第 19、25 步由合并负责人直接推送 `dev` 是实验室对平台合并动作的模拟，真实仓库若强制要求 PR 且未开放绕过权限，直接 `push` 到受保护分支会被拒绝）：**开发者不在日常开发中直接推送 `dev`，各自负责在功能分支同步最新 `dev` 并解决冲突；合并负责人只负责审核并通过 `--no-ff` 合入 `dev`**。每次执行 `git add` 前，先用对应身份创建或编辑表中指定的文件。

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 1 | 我的本地 | `git switch -c dev` |
| 2 | 我的本地 | `git push -u origin dev` |
| 3 | 我的本地 | `git switch -c feature-order` |
| 4 | 我的本地 | `git add aaa.txt` |
| 5 | 我的本地 | `git commit -m "order 订单生成"` |
| 6 | 我的本地 | `git push -u origin feature-order` |
| 7 | 协作者本地 | `git fetch origin` |
| 8 | 协作者本地 | `git switch dev` |
| 9 | 协作者本地 | `git switch -c feature-cart` |
| 10 | 协作者本地 | `git add cart.md` |
| 11 | 协作者本地 | `git commit -m "cart 购物车生成"` |
| 12 | 协作者本地 | `git add one.txt` |
| 13 | 协作者本地 | `git commit -m "cart 购物车完善"` |
| 14 | 协作者本地 | `git push -u origin feature-cart` |
| 15 | 合并负责人 | `git fetch origin` |
| 16 | 合并负责人 | `git switch dev` |
| 17 | 合并负责人 | `git merge origin/dev` |
| 18 | 合并负责人 | `git merge --no-ff origin/feature-order` |
| 19 | 合并负责人 | `git push` |
| 20 | 协作者本地 | `git fetch origin` |
| 21 | 协作者本地 | `git merge origin/dev` |
| 22 | 协作者本地 | `git push` |
| 23 | 合并负责人 | `git fetch origin` |
| 24 | 合并负责人 | `git merge --no-ff origin/feature-cart` |
| 25 | 合并负责人 | `git push` |

第 15–19 步由合并负责人审核并合入第一个功能分支 `origin/feature-order`，在 `dev` 上生成合并提交 `C6` 并推送到共享远程。

第 20–22 步体现“方案一”的责任划分：**协作者留在 `feature-cart` 上，把最新 `origin/dev`（`C6`）合入自己的功能分支（生成 `C7`）**。若两人改了同一文件，就在第 21 步由协作者本人解决冲突、执行 `git add <冲突文件>` 与 `git merge --continue` 并本地自测，随后第 22 步推送更新后的 `feature-cart`（普通 merge 无需强制推送）。

第 23–25 步体现“方案四”的统一收口：在 `dev` 未被他人继续推进的前提下，合并负责人获取更新后的 `origin/feature-cart`（已包含 `C6` 且零冲突），通过 `--no-ff` 合入 `dev` 生成 `C8` 并推送（对应平台点击 Merge PR/MR 按钮）。若期间另有他人更新了 `dev`，合并负责人应先执行 `git merge origin/dev` 同步本地 `dev`；若此时与 `origin/feature-cart` 存在冲突（或团队要求合入前始终基于最新 `dev` 验证），则让协作者重新执行第 20–22 步解决冲突并自测推送，再由合并负责人重新 `fetch`、审核并合入。

### 两个开发身份同步合并结果并清理分支（按需）

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 26 | 我的本地 | `git fetch origin` |
| 27 | 我的本地 | `git switch dev` |
| 28 | 我的本地 | `git merge origin/dev` |
| 29 | 我的本地 | `git branch -d feature-order` |
| 30 | 协作者本地 | `git fetch origin` |
| 31 | 协作者本地 | `git switch dev` |
| 32 | 协作者本地 | `git merge origin/dev` |
| 33 | 协作者本地 | `git branch -d feature-cart` |

第 25 步完成后，合并负责人的本地 `dev` 和共享远程 `dev` 都指向 `C8`。第 26–33 步把两位开发者的本地 `dev` 快进同步到 `C8`，并删除已合入的本地功能分支（真实远程仓库可用 `git push origin --delete <分支名>` 清理远程分支）。

### 变体：未 `push` 前用 `rebase` 同步（整理功能分支历史）

如果协作者希望功能分支历史更整洁（且尚未推送 `feature-cart`），可跳过第 14 步的提前推送，将第 20–22 步替换为以下三条命令：

| 顺序 | 执行者 | 命令 |
| ---: | --- | --- |
| 20 | 协作者本地 | `git fetch origin` |
| 21 | 协作者本地 | `git rebase origin/dev` |
| 22 | 协作者本地 | `git push -u origin feature-cart` |

该变体会把 `feature-cart` 上的两次提交重放为 `C7`、`C8` 挂在 `C6` 之后，避免在功能分支上留下反向 `merge` 节点（若遇冲突，解决并 `git add` 后执行 `git rebase --continue`）；随后合并负责人执行第 23–25 步，合并负责人的本地 `dev` 与共享远程 `dev` 推进到 `C9`（此时两位开发者的本地 `dev` 仍在 `C2`），继续执行第 26–33 步后，各身份的本地 `dev` 才全部同步到 `C9`。注意：如果此前已经执行过第 14 步推送，变基后需用 `git push --force-with-lease` 安全覆写个人远程分支（本教学模拟器与真实 Git 均支持 `--force-with-lease`，且会校验本地跟踪引用与远程一致、受分支保护约束）。

## Git 撤回与回滚速查

### 按开发阶段选择命令

1. **还没 `commit`**：想撤销修改，或撤销 `git add`，用 `git restore`。
      尚未add的 git restore .  已经add的 git restore --staged .然后 git restore .
3. **已经 `commit`，但没 `push`**：想撤回本地提交，用 `git reset`。
4. **已经 `commit`，并且 `push` 给了大家**：想安全撤回，用 `git revert`。

> 补充：如果已经 `commit`，但不想撤回整次提交、只想把其中某一个文件单独恢复成旧版本，也可以使用 `git restore --source=<版本号> <文件>`。

### 常用命令参考

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| 丢弃工作区修改（未 `add`） | `git restore <文件>` | 将工作区文件还原，未保存改动会被覆盖 |
| 撤销 `git add`（移出暂存区） | `git restore --staged <文件>` | 只取消暂存，本地代码改动保留 |
| 单文件恢复到指定历史版本 | `git restore --source=<版本号> <文件>` | 不改动分支提交历史，仅还原该文件 |
| 撤回本地提交（未 `push`） | `git reset [--soft \| --mixed \| --hard] <版本号>` | 如回退上一次提交用 `HEAD~1` |
| 安全撤回已 `push` 的提交 | `git revert <版本号>` | 生成一条反向修改的新提交，随后正常 `git push` |

### `git reset` 参数对比

决定用 `git reset` 后，看代码改动还要不要留着：

| 参数 | 撤销 `commit` | 撤销 `git add`（暂存区） | 删除工作区代码改动 |
| --- | :---: | :---: | :---: |
| `--soft` | 是 | 否（保留） | 否（保留） |
| `--mixed`（默认） | 是 | 是（清空） | 否（保留） |
| `--hard` | 是 | 是（清空） | **是（直接清空，慎用）** |

说明：

- `--soft`、`--mixed`、`--hard` 均只作用于本地仓库，且都会将分支指针回退到目标版本。
- 若提交已推送到远程，一般应优先使用 `git revert`。
- 确需用 `git reset` 覆盖远程历史时，还需配合 `git push --force-with-lease`（多人协作分支慎用）。

## Git 分支引用对照

![远程 main、origin/main 与本地 main 的对照](.inknote-assets/image-0878e89d-d239-4c78-9bbc-ee3a445c2837.png)

## 协作规范与注意事项

### 一、什么时候加 `--no-ff`，什么时候不加

> 核心判断标准：**往公共主干合入“业务分支”时加 `--no-ff`；只是为了“同步进度”时不要加 `--no-ff`。**

1. **推荐加 `--no-ff` 的场景**（在主干留下清晰的合入边界、护住第一父提交主线、方便用 `git revert -m 1 <合并节点>` 按功能一键回滚）：
   - **功能分支合入 `dev` / `main`**：如 `git merge --no-ff origin/feature-order`、`git merge --no-ff origin/feature-cart`（避免触发快进引发“狐尾合并”）。
   - **需求集成分支 / 发布分支合入 `main`**：如 `git merge --no-ff origin/feat/order-refactor`，在主干明确记录某次需求或版本的上线节点。
2. **不需要（甚至不应该）加 `--no-ff` 的场景**（避免产生无意义的冗余合并节点）：
   - **本地分支同步同名远程分支**：如切回 `dev` 执行 `git merge origin/dev`（纯追平进度应走快进，严谨写法可用 `git merge --ff-only origin/dev`）。
   - **功能分支反向同步最新主干**：如在 `feature-cart` 上执行 `git merge origin/dev`（已有分叉会自动建合并节点，未分叉时直接快进最清爽）。
   - **团队规定“纯线性历史”规范**：统一使用 `rebase` + 快进合并，或在平台上使用 **Squash and Merge** 压成单个提交。
   - **个人零碎小改动**：临时改注释或拼写错误，无需保留分支痕迹。
3. **三句口诀速查**：

| 合并方向 | 示例 | 是否加 `--no-ff` | 说明 |
| --- | --- | :---: | --- |
| 功能进主干 | `feature-*` → `dev` / `main` | **建议加** | 留边界、护主线（防狐尾合并）、方便整功能回滚 |
| 功能追主干 | `origin/dev` → `feature-*` | **不用加** | 该快进就快进，分叉时会自动创建合并提交 |
| 同名追远程 | `origin/dev` → `dev` | **不要加** | 纯快进追平远程进度，防止制造多余的合并节点 |

### 二、多人分支协作要点

1. **谁后合入，谁负责同步目标分支**：合入顺序不固定；前一条功能分支合入 `dev` 后，后合入的开发者应留在自己的功能分支上执行 `git fetch origin` 与 `git merge origin/dev`（或未 `push` 前用 `git rebase origin/dev`）对齐最新进度、解决冲突并自测推送，再由合并负责人审核收口。
2. **提交说明语义清晰**：每次 `commit` 写明模块与具体改动（如 `order 订单生成`、`cart 购物车新增`），避免泛泛的占位文案。
3. **收尾同步并清理分支**：目标分支推送后，各开发者及时切回 `dev` 执行 `git fetch origin` 与 `git merge origin/dev` 快进同步，并用 `git branch -d <功能分支>` 删除已合入的本地分支（真实远程仓库配合 `git push origin --delete <分支名>` 或开启平台自动删除源分支）。
