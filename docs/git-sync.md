# Git 分支同步与合并指南

**先看当前分支，再看命令里写的分支扮演什么角色。** 假设你现在在 `dev`，下面每一行都从相同的初始状态出发。

| 命令 | 从哪里取提交 | 谁接收更新 |
| --- | --- | --- |
| `git fetch origin` | 远程仓库 `origin` | 本地的 `origin/dev`、`origin/master` 等跟踪分支 |
| `git merge master` | 本地 `master` | 当前分支 `dev` |
| `git merge origin/master` | 本地记录的 `origin/master` | 当前分支 `dev` |
| `git pull --no-rebase origin master` | 远程 `master` | 先获取，再合入当前分支 `dev` |
| `git push origin master` | 本地 `master` | 远程 `master`，成功后通常也更新本地 `origin/master` |

**在 `dev` 上执行 `git push origin master`，不会把 `dev` 独有的提交发出去。** 但如果本地 `master` 有尚未推送的提交，这条命令可能直接把它们发布到远程 `master`。

本文按真实 Git 的常规克隆配置举例，远程仓库名为 `origin`。如果你的主分支叫 `main`，把示例里的 `master` 换成 `main`。在 Git 命令实验室中练习时，请以[实验室支持的命令](../README.md#支持的命令)为准。

## 1. 为什么 fetch 之后，文件还是原样？

同一个 `dev` 在日常交流中可能指三个位置。

| 名称 | 保存在哪里 | 表示什么 |
| --- | --- | --- |
| `dev` | 你的电脑 | 你可以切换过去、直接提交的本地分支 |
| `origin/dev` | 你的电脑 | Git 最近一次获知的远程 `dev` 的位置，可能已过时 |
| 远程仓库里的 `dev` | 服务器 | 团队共享的分支，同事推送或平台合并都可能改变它 |

假设起初三者都指向提交 `B`，你一直在本地 `dev` 上。每个字母代表一次提交，下面的步骤按顺序发生。

| 发生的事 | 本地 `dev` | 本地 `origin/dev` | 远程 `dev` |
| --- | :---: | :---: | :---: |
| 同事推送了 `C` | B | B | C |
| 你执行 `git fetch origin` | B | C | C |
| 你执行 `git merge --ff-only origin/dev` | C | C | C |
| 你修改文件，暂存并提交了 `D` | D | C | C |
| 你成功执行 `git push origin dev` | D | D | D |

`fetch` 让你知道同事做了什么，工作区文件要等你整合后才会跟着变。成功推送 `dev` 后，一般无需再为这次推送执行 `fetch`。但它不会顺便刷新同事刚更新的 `origin/master`。

需要同时清理远程已删除分支留下的跟踪记录时，可以用 `git fetch -p origin`。`-p` 是 `--prune` 的简写。在常规分支映射下，清理 `origin/feature-login` 会保留本地 `feature-login`。

## 2. 我在功能分支上，该合并 dev 还是 origin/dev？

假设当前分支是 `feature-login`。同事已把 `D` 推到远程 `dev`，你在本地 `dev` 还有一个未推送的提交 `L`。执行 `git fetch origin` 后，提交关系如下。

```text
      L   dev
     /
A───B───C───D   origin/dev
     \
      F   feature-login（当前）
```

- `git merge dev` 会带入 `L`，不会带入 `C`、`D`。
- `git merge origin/dev` 会带入 `C`、`D`，不会带入 `L`。

两条 `merge` 都只读取本地已有的提交。想同步团队已发布的进度，可以留在功能分支上，先看差异再合并。

```bash
git switch feature-login
git fetch origin
git log --oneline HEAD..origin/dev    # 对方有、当前分支还没有的提交
git diff --stat HEAD...origin/dev     # 从共同祖先到 origin/dev 的文件变化
git merge origin/dev
```

### 什么时候可以用 pull？

`git pull` 会先执行 `fetch`，再把选定的远程分支整合到**当前分支**。它不会替你切换分支。省略远程和分支名时，通常使用当前分支的上游，也就是它默认跟踪的分支。可用 `git branch -vv` 查看。

| 当前场景 | 命令 | 获取之后的动作 |
| --- | --- | --- |
| 在 `dev` 上跟进远程 `dev` | `git pull --ff-only origin dev` | 仅允许快进，分叉时停止 |
| 在 `feature-login` 上合入远程 `dev` | `git pull --no-rebase origin dev` | 用合并方式整合到 `feature-login` |
| 在个人功能分支上整理未共享的提交 | `git pull --rebase origin dev` | 将自己的提交重放到获取的 `dev` 之上 |

在常规配置下，`git pull --no-rebase origin dev` 可以理解为先执行 `git fetch origin dev`，再执行 `git merge origin/dev`。这里明确指定了 `dev`，获取范围通常比 `git fetch origin` 小。

直接写 `git pull` 时，具体行为受 Git 版本和配置影响。若整合阶段失败，获取阶段可能已经更新了 `origin/dev`。变基会改写被重放的提交，如果同事已经基于这些提交开发，优先使用合并。

## 3. 怎样判断该用哪种 merge？

**快进**表示当前分支沿已有提交历史向前移动就能到达对方。**分叉**表示两边各自都有对方没有的提交。

| 命令 | 可以快进时 | 已经分叉时 |
| --- | --- | --- |
| `git merge --ff-only origin/dev` | 快进 | 停止，保留原状 |
| `git merge origin/dev`（常规配置） | 快进 | 创建合并提交，遇到冲突会暂停 |
| `git merge --no-ff origin/dev` | 创建合并提交 | 创建合并提交，遇到冲突会暂停 |

三种方式有一个共同点。如果当前分支已经包含来源分支的全部提交，Git 会提示 `Already up to date.`。**本地领先远程时也会看到这句话。**

要确认本地 `dev` 与远程记录是否指向同一提交，可以执行以下命令。

```bash
git fetch origin
git rev-list --left-right --count dev...origin/dev
```

左边是本地独有的提交数，右边是远程跟踪分支独有的提交数。

| 输出示例 | 如何判断 | 下一步 |
| --- | --- | --- |
| `0 0` | 两边一致 | 无需同步 |
| `0 3` | 本地落后 3 个提交 | 在 `dev` 上执行 `git merge --ff-only origin/dev` |
| `2 0` | 本地领先 2 个提交 | 用 `git log --oneline origin/dev..dev` 检查会推送什么 |
| `2 3` | 已分叉 | 先查看双方提交，再按协作方式决定如何整合 |

## 4. dev01 已合入 master，还需要 add 和 commit 吗？

**如果已经快进成功，或 Git 已经创建了合并提交，就可以直接推送。** `git add` 选择要暂存的文件改动，`git commit` 把暂存内容记录为本地提交，`git push` 发布已提交的历史。重复暂存或提交没有必要。

如果你此刻就在 `master` 上，先检查合并状态和即将发布的提交。以下示例假设远程已有 `master`，且团队允许直接推送。

```bash
git fetch origin
git status
git log --oneline origin/master..master
```

确认合并已完成、待推送的提交都符合预期后，执行 `git push origin master`。如果只有平台上的 PR 已合并，远程目标分支已经更新，回到本地 `master` 执行 `git pull --ff-only origin master` 即可。

| `git status` 或刚才的命令显示什么 | 还要做什么 |
| --- | --- |
| 快进成功，或已生成合并提交 | 无需再次 `add`、`commit` |
| 普通合并因冲突暂停 | 编辑冲突文件，对每个已解决的文件执行 `git add <文件路径>`，再执行 `git merge --continue` |
| `git merge --no-commit` 在提交前暂停 | 检查暂存内容后执行 `git commit`。单独使用 `--no-commit` 无法暂停快进 |
| `git merge --squash` 已生成暂存改动 | 检查后执行 `git commit`，得到一个普通提交 |

### 如果还没合并，怎么从头做？

先确认工作区和暂存区干净，再同步目标分支。下面分两步，避免误推本地 `master` 上已有的额外提交。

```bash
git switch master
git fetch origin
git merge --ff-only origin/master
git rev-list --left-right --count master...origin/master
```

若前面任何一步失败，或最后输出不是 `0 0`，先查清原因。确认一致后，合入本地 `dev01`。如果要合入同事已经推送的版本，改用 `git merge origin/dev01`。

```bash
git merge dev01
git status
git log --oneline origin/master..master
```

合并成功、检查通过后再执行 `git push origin master`。若团队希望即使能快进也留下合并节点，可以把上面的合并命令换成 `git merge --no-ff dev01`。

## 5. push 里写的分支到底是哪一端？

常用格式是 `git push <远程仓库名> <本地来源>:<远程目标>`。在常规配置下，`git push origin master` 等同于 `git push origin master:master`。

假设当前在 `dev`，`HEAD` 指向 `dev` 的最新提交。

| 命令 | 本地来源 | 远程目标 |
| --- | --- | --- |
| `git push` | 常见配置下为 `dev` | 使用同名上游时为 `dev`，缺少上游时可能报错 |
| `git push -u origin dev` | `dev` | `dev`，同时设置上游，适合首次推送 |
| `git push origin master` | `master` | `master` |
| `git push origin dev:master` | `dev` | `master` |
| `git push origin HEAD:master` | 当前提交 | `master` |

最后两条会直接尝试更新远程 `master`，不会先把 `dev` 合入本地 `master`。**跨分支推送不会自动合并两边的历史。**

如果 `git push origin master` 因 `non-fast-forward` 被拒绝，先执行 `git fetch origin`，再用 `git log --oneline --left-right master...origin/master` 查看两边独有的提交。整合并验证后再推送。若提示分支受保护，按仓库要求发起合并请求（PR 或 MR），避免强推公共分支。

## 6. 团队协作速查

以下以 `feature-login → dev → master` 为例。用 `origin/分支名` 获取团队最新进度前，先执行 `git fetch origin`。

| 想做的事 | 在哪里操作 | 常用做法 |
| --- | --- | --- |
| 同步自己的本地 `dev` | `dev` | `git merge --ff-only origin/dev` |
| 开发中同步团队进度 | `feature-login` | `git merge origin/dev` |
| 提交功能供审核 | `feature-login` | `git push -u origin feature-login`，再发起指向 `dev` 的 PR/MR |
| 合入功能或发布版本 | 平台 | 依次审核合并 `feature-login → dev`、`dev → master`，无需先切换本地分支 |
| 平台合并后更新本地 | 对应目标分支 | 例如在 `master` 上执行 `git pull --ff-only origin master` |

平台上的合并方式决定了最终历史。以 GitHub 为例，**Create a merge commit** 保留原提交并创建合并节点，**Squash and merge** 把改动合成一个普通提交，**Rebase and merge** 把提交逐个重放到目标分支。按团队希望保留的历史选择即可。

## 官方参考

- [远程分支与上游](https://git-scm.com/book/en/v2/Git-Branching-Remote-Branches)、[fetch](https://git-scm.com/docs/git-fetch)、[pull](https://git-scm.com/docs/git-pull)、[push](https://git-scm.com/docs/git-push)
- [merge](https://git-scm.com/docs/git-merge)、[rebase](https://git-scm.com/docs/git-rebase)、[rev-list](https://git-scm.com/docs/git-rev-list)、[GitHub 的 PR 合并方式](https://docs.github.com/en/pull-requests/reference/pull-request-merges)
