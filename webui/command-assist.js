/* 补全和推荐只生成输入文本，不执行命令；同一数据逻辑可在 Node 中验证。 */
(function (root) {
  'use strict';
  const { ACTORS, hasConflictMarkers } = typeof module !== 'undefined' && module.exports ? require('./simulator.js') : root.GitSimulator;
  const catalog = {
    status: ['查看仓库与文件状态', 'status [-s | --short]'],
    log: ['查看提交历史', 'log [--oneline] [--graph] [--all] [-n <数量>]'],
    diff: ['查看文件差异', 'diff [--cached | --staged]'],
    show: ['查看提交说明和文件改动', 'show [引用]'],
    restore: ['取消暂存、丢弃修改或按提交恢复文件', 'restore [--source=<引用>] [--staged] <文件…> | restore [--staged] .'],
    stash: ['临时保存与恢复改动', 'stash push [-u] [-m "说明"] | stash list | stash (pop|apply|drop) [stash@{n}] | stash clear'],
    remote: ['查看虚拟远程仓库', 'remote [-v]'],
    add: ['暂存文件的当前内容', 'add <文件…> | add . | add -A | add -u [文件…]'],
    commit: ['保存提交或修订最近一次提交', 'commit [-a] -m "说明" | commit --amend (-m "说明" | --no-edit)'],
    branch: ['列出、创建、改名或删除分支', 'branch [-a | -r] [-vv] | branch <名称> [引用] | branch -m [旧名] <新名> | branch (-d | -D) <名称>'],
    switch: ['专门切换或创建分支', 'switch <分支> | switch -c <新分支> [起点] | switch - | switch --detach <引用>'],
    checkout: ['切换分支、查看提交或恢复文件', 'checkout <引用> | checkout -b <新分支> [起点] | checkout [引用] -- <文件>'],
    'cherry-pick': ['把指定提交的改动摘取到当前分支', 'cherry-pick <提交…> | cherry-pick (--continue | --abort | --skip)'],
    reflog: ['查看本页面的 HEAD 更新记录', 'reflog [--oneline]；用 HEAD@{n} 找回历史位置'],
    tag: ['列出、创建或删除本地版本标签', 'tag [名称 [引用]] | tag -a <名称> [引用] -m "说明" | tag -d <名称>'],
    rm: ['删除跟踪文件并暂存，或仅取消跟踪', 'rm [--cached] <文件…>'],
    mv: ['移动或改名普通文件', 'mv <来源文件> <目标文件>'],
    merge: ['合并另一条历史', 'merge [--no-ff | --ff-only | --squash] [-m "说明"] <引用> | merge --continue | merge --abort'],
    rebase: ['把提交重放到新基点', 'rebase <引用> | rebase --continue | rebase --abort'],
    reset: ['调整 HEAD、暂存区或工作区', 'reset [--soft | --mixed | --hard] [引用]'],
    revert: ['用新提交撤回一次改动', 'revert <普通提交> | revert --continue | revert --abort'],
    fetch: ['下载虚拟远程的最新历史', 'fetch [--prune | -p] [origin]'],
    pull: ['下载并整合远程历史', 'pull [--rebase | --no-rebase | --ff-only] [origin [分支]]'],
    push: ['推送、安全覆写或删除虚拟远程分支', 'push [--force-with-lease] [origin [分支]] | push (-u | --set-upstream) origin <分支> | push origin (--delete | -d) <分支>']
  };
  const quote = text => /^[^\s"'\\;&|`<>]+$/.test(text) ? text : '"' + text.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const headId = state => state.head.branch ? state.branches[state.head.branch] : state.head.id;
  const ancestor = (state, base, tip) => {
    const seen = new Set(), queue = [tip];
    while (queue.length) {
      const id = queue.pop();
      if (!id || seen.has(id)) continue;
      if (id === base) return true;
      seen.add(id); queue.push(...(state.commits[id]?.parents || []));
    }
    return false;
  };

  /** 容忍尚未闭合的引号，并保留每个词的范围；补全光标所在词时不覆盖后面的参数。 */
  function tokens(input) {
    const result = [];
    let start = -1, value = '', quoted = '';
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (start < 0 && /\s/.test(ch)) continue;
      if (start < 0) start = i;
      if (quoted) {
        if (ch === quoted) quoted = '';
        else if (ch === '\\' && quoted === '"' && ['"', '\\'].includes(input[i + 1])) value += input[++i];
        else value += ch;
      } else if (ch === '"' || ch === "'") quoted = ch;
      else if (/\s/.test(ch)) { result.push({ start, end: i, value }); start = -1; value = ''; }
      else if (/[;&|`<>]/.test(ch)) return null;
      else value += ch;
    }
    if (start >= 0) result.push({ start, end: input.length, value });
    return result;
  }

  function contextAt(input, caret) {
    const words = tokens(input);
    if (!words) return null;
    const active = words.find(t => t.start <= caret && t.end >= caret) || { start: caret, end: caret, value: '' };
    const partial = tokens(input.slice(active.start, caret));
    const prefix = partial?.[0]?.value || '';
    const before = words.filter(t => t.end <= active.start).map(t => t.value);
    // 只在识别补全上下文时忽略命令大小写，保留原始输入和参数。
    if (before[0]?.toLowerCase() === 'git') before.shift();
    if (before.length) before[0] = before[0].toLowerCase();
    return { active, prefix, before, words };
  }

  /** 所有候选来自教学版支持范围；引用仅来自本地对象和本地远程跟踪引用。 */
  function complete(input, caret, context, force = false) {
    if (input.length > 2000 || (!input.trim() && !force)) return [];
    const at = contextAt(input, Math.max(0, Math.min(input.length, caret)));
    if (!at) return [];
    const { active, prefix, before } = at, state = context.state;
    const foldedPrefix = prefix.toLowerCase();
    const owner = context.mode && context.mode !== 'local' ? ACTORS[context.mode]?.owner : null;
    let choices = [];
    const offer = (text, description, kind = '参数', edit = null) => choices.push({ text, description, kind, edit });
    const refs = (branchesOnly = false) => {
      for (const name of Object.keys(state.branches)) offer(name, owner ? owner + '本地分支' : name === state.head.branch ? '当前本地分支' : '本地分支', '分支');
      if (branchesOnly) return;
      for (const name of Object.keys(state.tracking)) offer('origin/' + name, '本地远程跟踪引用', '引用');
      for (const name of Object.keys(state.tags || {})) offer(name, '本地版本标签', '标签');
      offer('HEAD', '当前提交', '引用');
      (state.reflog || []).slice(0, 10).forEach((item, n) => offer('HEAD@{' + n + '}', item.message, '更新记录'));
      let id = headId(state);
      for (let n = 1; n <= 9; n++) {
        id = state.commits[id]?.parents[0]; if (!id) break;
        offer('HEAD~' + n, '沿第一父链向前 ' + n + ' 次', '引用');
        if (n === 1) offer('HEAD^', '当前提交的第一个父提交', '引用');
      }
      if (state.commits[headId(state)]?.parents[1]) offer('HEAD^2', '合并提交的第二个父提交', '引用');
      for (const commit of Object.values(state.commits).sort((a, b) => b.order - a.order)) {
        if (['revert', 'cherry-pick'].includes(before[0]) && commit.parents.length > 1) continue;
        offer(commit.id, commit.message, '提交');
        if (/^[0-9a-f]/.test(foldedPrefix)) offer(commit.hash, commit.message, '提交');
      }
    };
    const newBranch = () => {
      let name = 'feature', n = 2;
      while (Object.hasOwn(state.branches, name)) name = 'feature-' + n++;
      offer(name, '可修改为你想创建的分支名', '新分支');
    };
    if (!before.length) {
      if (prefix) offer('git', '添加 Git 命令前缀', '命令');
      for (const [name, [description]] of Object.entries(catalog)) offer(name, description, '命令');
    } else {
      const [name, ...args] = before, positional = args.filter(x => !x.startsWith('-'));
      const options = (items) => { for (const [flag, description] of items) if (!args.includes(flag)) offer(flag, description); };
      switch (name) {
        case 'status':
          if (!args.length) options([['-s', '以两列简写展示变更状态'], ['--short', '以两列简写展示变更状态']]);
          break;
        case 'log':
          if (args.at(-1) === '-n') { offer('5', '示例：查看最近 5 条提交', '数量'); offer('10', '示例：查看最近 10 条提交', '数量'); }
          else {
            options([['--oneline', '每个提交显示一行'], ['--graph', '显示父子拓扑'], ['--all', '显示所有本地引用可达的历史']]);
            if (!args.includes('-n') && !args.some(x => /^-[1-9]\d*$/.test(x))) offer('-n', '限制显示最近多少条提交');
          }
          break;
        case 'diff': if (!args.length) options([['--cached', '比较暂存区与 HEAD'], ['--staged', '比较暂存区与 HEAD（--cached 同义写法）']]); break;
        case 'show': if (!args.length) refs(); break;
        case 'remote': if (!args.length) offer('-v', '查看模拟远程的获取与推送信息'); break;
        case 'restore': {
          if (state.pending) break;
          if (['--source', '-s'].includes(args.at(-1))) { refs(); break; }
          if (foldedPrefix.startsWith('--source=')) {
            for (const branch of Object.keys(state.branches)) offer('--source=' + branch, '从本地分支快照恢复', '引用');
            for (const branch of Object.keys(state.tracking)) offer('--source=origin/' + branch, '从远程跟踪引用恢复', '引用');
            for (const tag of Object.keys(state.tags || {})) offer('--source=' + tag, '从标签快照恢复', '标签');
            offer('--source=HEAD', '从当前提交恢复', '引用');
            offer('--source=HEAD~1', '从上一提交恢复', '引用');
            for (const commit of Object.values(state.commits).sort((a, b) => b.order - a.order)) offer('--source=' + commit.id, commit.message, '提交');
            break;
          }
          const hasSource = args.some(x => x === '--source' || x === '-s' || x.startsWith('--source='));
          const staged = args.includes('--staged');
          if (!staged) offer('--staged', '恢复暂存区（默认从 HEAD 取消暂存，保留工作区）');
          if (!hasSource) { offer('--source=', '从指定提交恢复文件，如 --source=HEAD~1', '参数', 'prefix'); offer('-s', '--source 的简写，后接提交引用'); }
          const usedPaths = [];
          for (let i = 0; i < args.length; i++) {
            if (['--source', '-s'].includes(args[i])) { i++; continue; }
            if (!args[i].startsWith('-')) usedPaths.push(args[i]);
          }
          offer('.', staged ? '恢复全部暂存区路径' : hasSource ? '从指定提交恢复全部已跟踪文件' : '丢弃所有已跟踪文件的未暂存修改', '文件');
          for (const file of context.files) {
            const known = Object.hasOwn(state.index, file.path) || ((staged || hasSource) && Object.hasOwn(state.commits[headId(state)].tree, file.path));
            if (known && !usedPaths.includes(file.path)) offer(file.path, staged ? '恢复该文件暂存区快照' : hasSource ? '从指定提交恢复该文件到工作区' : '恢复为暂存区内容，丢弃未暂存修改', '文件');
          }
          break;
        }
        case 'stash':
          if (!args.length) {
            if (!state.pending) { offer('push', '临时保存改动'); if (state.stashes.length) { offer('pop', '恢复并移除记录，冲突时保留'); offer('apply', '恢复并保留记录'); offer('drop', '移除指定记录'); offer('clear', '移除所有虚拟 stash 记录'); } }
            offer('list', '列出暂存记录');
          } else if (['pop', 'apply', 'drop'].includes(args[0]) && args.length === 1 && !state.pending) {
            state.stashes.forEach((item, n) => offer('stash@{' + n + '}', item.message, '暂存记录'));
          } else if (args[0] === 'push' && !state.pending) {
            if (args.at(-1) === '-m') { if (!prefix) offer('', '在引号内填写暂存说明', '说明', 'message'); }
            else {
              options([['-u', '包含未跟踪文件'], ['-m', '指定暂存说明']]);
            }
          }
          break;
        case 'add': {
          if (['-A', '--all'].includes(args[0])) break;
          const updateOnly = ['-u', '--update'].includes(args[0]);
          if (!updateOnly) offer('.', '暂存所有新增、修改和删除', '文件');
          const paths = [...context.files].sort((a, b) => Number(b.unstaged || b.untracked || b.conflict) - Number(a.unstaged || a.untracked || a.conflict));
          for (const file of paths) {
            if (updateOnly && !Object.hasOwn(state.index, file.path) && !file.conflict) continue;
            if (!args.includes(file.path)) offer(file.path, file.conflict ? '冲突文件：检查内容后暂存' : file.untracked ? '未跟踪文件：add 后纳入暂存区' : file.unstaged ? '有待暂存的改动' : '已跟踪文件', '文件');
          }
          if (!args.length) {
            offer('-u', '仅暂存已跟踪文件的修改和删除（不含未跟踪）');
            offer('-A', '暂存全部新增、修改和删除');
            offer('--update', '-u 的完整写法');
            offer('--all', '-A 的完整写法');
          }
          break;
        }
        case 'commit':
          if (args.at(-1) === '-m' || args.at(-1) === '-am') { if (!prefix) offer('', '在引号内填写提交说明', '说明', 'message'); }
          else { if (!args.includes('-m') && !args.includes('--no-edit') && !args.includes('-am')) offer('-m', '填写提交说明'); if (!args.includes('-a') && !args.includes('-am')) offer('-a', '自动暂存已跟踪文件，不包含未跟踪文件'); if (!args.includes('--amend')) offer('--amend', '用新提交替换最近提交的位置'); else if (!args.includes('-m')) offer('--no-edit', '沿用原提交说明'); }
          break;
        case 'branch':
          if (!args.length) { offer('-d', '仅删除已合入的非当前分支'); offer('-D', '强制删除非当前本地分支（忽略合入检查）'); offer('-m', '修改本地分支名称'); options([['-a', '列出本地与远程跟踪分支'], ['-r', '仅列出本地远程跟踪分支'], ['-vv', '查看上游与领先/落后关系']]); newBranch(); }
          else if (args.length === 1 && ['-d', '-D'].includes(args[0])) {
            for (const name of Object.keys(state.branches)) if (name !== state.head.branch) offer(name, args[0] === '-D' ? '待强制删除的本地分支' : '待删除的本地分支，请确认已合入', '分支');
          }
          else if (args.every(x => ['-a', '-r', '-vv'].includes(x))) {
            const listFlags = [['-vv', '查看上游与领先/落后关系']];
            if (!args.includes('-r')) listFlags.unshift(['-a', '列出本地与远程跟踪分支']);
            if (!args.includes('-a')) listFlags.unshift(['-r', '仅列出本地远程跟踪分支']);
            options(listFlags);
          }
          else if (args[0] === '-m') { if (args.length === 1) refs(true); newBranch(); }
          else if (args.length === 1 && !args[0].startsWith('-')) refs();
          break;
        case 'switch': case 'checkout':
          if (name === 'checkout' && args.includes('--')) {
            if (!args.includes('.')) offer('.', '恢复全部来源文件，不切换分支', '文件');
            for (const file of context.files) if (!args.includes(file.path) && (args.indexOf('--') !== 0 || Object.hasOwn(state.index, file.path))) offer(file.path, '恢复文件内容，不切换分支', '文件');
          } else if (!args.length) { offer(name === 'switch' ? '-c' : '-b', '创建并切换到新分支（可指定起点）'); offer('--detach', '查看指定提交，进入分离 HEAD'); if (state.previousCheckout) offer('-', '回到上一次切换的位置'); if (name === 'checkout') offer('--', '恢复文件，不切换分支'); refs(name === 'switch'); for (const branch of Object.keys(state.tracking)) if (!Object.hasOwn(state.branches, branch)) offer(branch, '从 origin/' + branch + ' 创建同名本地分支并切换', '分支'); }
          else if (args.length === 1 && args[0] === (name === 'switch' ? '-c' : '-b')) newBranch();
          else if (args.length === 2 && args[0] === (name === 'switch' ? '-c' : '-b')) refs();
          else if (args[0] === '--detach' && args.length === 1) refs();
          break;
        case 'merge':
          if (!args.length && state.pending?.type === 'merge') {
            if (!state.pending.unresolved.length) offer('--continue', '已暂存解决结果后继续');
            offer('--abort', '中止操作并恢复开始前的状态');
          } else if (!state.pending) {
            if (args.at(-1) === '-m') { if (!prefix) offer('', '在引号内填写合并提交说明', '说明', 'message'); break; }
            const hasMode = args.some(x => ['--no-ff', '--ff-only', '--squash'].includes(x));
            const hasMessage = args.includes('-m');
            const mergeRefs = [];
            for (let i = 0; i < args.length; i++) {
              if (args[i] === '-m') { i++; continue; }
              if (!args[i].startsWith('-')) mergeRefs.push(args[i]);
            }
            if (!hasMode) {
              offer('--no-ff', '需要合并时强制创建双亲合并提交');
              if (!hasMessage) {
                offer('--ff-only', '仅允许快进合并，历史分叉则中止报错');
                offer('--squash', '把目标分支改动压缩到暂存区，等待手动 commit');
              }
            }
            if (!hasMessage && !args.includes('--ff-only') && !args.includes('--squash')) offer('-m', '自定义合并提交说明');
            if (!mergeRefs.length) refs();
          }
          break;
        case 'rebase': case 'revert': case 'cherry-pick':
          if (!args.length && state.pending?.type === name) {
            if (!state.pending.unresolved.length && (name !== 'cherry-pick' || context.files.some(f => f.staged))) offer('--continue', '已暂存解决结果后继续');
            offer('--abort', '中止操作并恢复开始前的状态');
            if (name === 'cherry-pick') offer('--skip', '丢弃当前摘取结果并继续后续提交');
          } else if (!state.pending && !positional.length && !args.length) {
            refs();
          }
          else if (name === 'cherry-pick' && !state.pending && args.every(x => !x.startsWith('-'))) refs();
          break;
        case 'rm': case 'mv':
          if (name === 'rm' && !args.length) offer('--cached', '只取消跟踪，保留工作区文件');
          if (name === 'rm' || args.length === 0) for (const file of context.files) if (Object.hasOwn(state.index, file.path) && !args.includes(file.path)) offer(file.path, '已跟踪文件', '文件');
          break;
        case 'tag':
          if (!args.length) { offer('-l', '列出标签'); offer('-d', '删除本地标签'); offer('-a', '创建带说明的本地标签'); offer('v1.0', '可编辑版本号', '新标签'); }
          else if (args[0] === '-d') for (const name of Object.keys(state.tags || {})) offer(name, '待删除的本地标签', '标签');
          else if (args.at(-1) === '-m' && !prefix) offer('', '填写标签说明', '说明', 'message');
          else if (args[0] === '-a') { if (args.length === 1) offer('v1.0', '可编辑版本号', '新标签'); else if (!args.includes('-m')) { offer('-m', '填写标签说明'); refs(); } }
          else if (args.length === 1 && !args[0].startsWith('-')) refs();
          break;
        case 'reset':
          if (!args.some(x => x.startsWith('-'))) options([['--soft', '仅移动 HEAD，保留暂存区和工作区'], ['--mixed', '移动 HEAD 并重置暂存区，保留工作区'], ['--hard', '同时覆盖已跟踪的工作区改动，请谨慎']]);
          if (!positional.length) refs();
          break;
        case 'fetch':
          if (!args.some(x => ['--prune', '-p'].includes(x))) options([['--prune', '获取更新并清理远程已删除的跟踪引用'], ['-p', '--prune 的简写']]);
          if (!positional.length) offer('origin', '虚拟远程仓库', '远程');
          break;
        case 'pull':
          if (!args.some(x => x.startsWith('-'))) options([['--ff-only', '仅允许快进整合，分叉则中止报错'], ['--rebase', '下载后使用变基整合'], ['--no-rebase', '下载后使用合并整合']]);
          if (!positional.length) offer('origin', '虚拟远程仓库', '远程');
          else if (positional.length === 1 && positional[0] === 'origin') for (const branch of Object.keys(state.remote.branches)) offer(branch, '要拉取的远程分支', '分支');
          break;
        case 'push': {
          const hasUpstream = args.some(x => ['-u', '--set-upstream'].includes(x));
          const hasDelete = args.some(x => ['--delete', '-d'].includes(x));
          const hasLease = args.includes('--force-with-lease');
          if (!hasDelete) {
            if (!hasUpstream) options([['-u', '推送并设置上游，需要 origin 和分支'], ['--set-upstream', '-u 的完整写法']]);
            if (!hasLease) offer('--force-with-lease', '核对远程未变更后安全覆写（常用于 rebase/amend 后）');
            if (!hasUpstream && !hasLease) options([['--delete', '删除共享远程分支，需要 origin 和分支'], ['-d', '--delete 的简写']]);
          }
          if (!positional.length) offer('origin', '虚拟远程仓库', '远程');
          else if (positional.length === 1 && positional[0] === 'origin') {
            for (const branch of Object.keys(hasDelete ? state.remote.branches : state.branches)) {
              offer(branch, hasDelete ? '要删除的共享远程分支' : '要推送的本地分支', '分支');
            }
          }
          break;
        }
      }
    }
    // 优先保留原样前缀和原有推荐顺序。已写对的 -d 等不能被 Tab 换成含义不同的 -D。
    const exact = [], folded = [], seen = new Set();
    const alreadyValid = choices.some(c => c.text === active.value);
    for (const choice of choices) {
      const { text, edit } = choice;
      if (seen.has(text)) continue;
      seen.add(text);
      if (edit !== 'message') {
        const lower = text.toLowerCase();
        if (!lower.startsWith(foldedPrefix) || (alreadyValid && lower === active.value.toLowerCase())) continue;
      }
      (text.startsWith(prefix) ? exact : folded).push(choice);
    }
    return exact.concat(folded).slice(0, 12).map(c => {
      const text = c.edit === 'message' ? '""' : quote(c.text);
      const suffix = input.slice(active.end), space = !c.edit && !suffix ? ' ' : '';
      const value = input.slice(0, active.start) + text + space + suffix;
      const cursor = active.start + text.length + space.length - (c.edit === 'message' ? 1 : 0);
      return { label: c.edit === 'message' ? '"说明"' : c.text, description: c.description, kind: c.kind, value, start: cursor, end: cursor };
    });
  }

  function usage(input, context = {}) {
    const parts = tokens(input.trim());
    if (!parts) return '一次输入一条 Git 命令';
    const name = parts[0]?.value === 'git' ? parts[1]?.value : parts[0]?.value;
    const currentTarget = context.state?.head.branch && (context.state.upstreams[context.state.head.branch] || context.state.head.branch);
    const protectedCurrent = context.state?.pullRequests?.protected && ['main', 'dev'].includes(currentTarget);
    if (name === 'commit' && protectedCurrent) return 'commit 只保存本地提交。当前目标受保护，请在功能分支发布，再通过 PR 审核合入。';
    if (name === 'push' && context.state) {
      const rawArgs = parts.slice(parts[0]?.value === 'git' ? 2 : 1).map(item => item.value);
      const args = rawArgs.filter(item => !item.startsWith('-'));
      const deleting = rawArgs.some(item => ['--delete', '-d'].includes(item));
      const source = args[0] === 'origin' && args[1] ? args[1] : context.state.head.branch;
      const target = args[0] === 'origin' && args[1] ? args[1] : context.state.upstreams[source];
      if (context.state.pullRequests?.protected && ['main', 'dev'].includes(target)) {
        return deleting
          ? '目标分支受保护：不能删除受保护的远程公共分支。'
          : '目标分支受保护：请推送功能分支，再通过 PR 审核合入。';
      }
    }
    if (context.mode === 'remote') {
      if (name === 'commit') return '协作者用法：git ' + catalog.commit[1] + ' · 保存到协作者本地，之后 git push 发布到共享远程';
      if (!Object.hasOwn(catalog, name)) return '协作者与我的本地支持相同命令；switch 切分支，commit 后需要 push';
    }
    if (context.mode === 'integrator') {
      if (name === 'commit') return '合并负责人用法：git ' + catalog.commit[1] + ' · 保存到本地仓库，之后 git push 发布到共享远程';
      if (!Object.hasOwn(catalog, name)) return protectedCurrent
        ? '合并负责人：公共分支受保护，请在 PR 审核中核对改动、讨论及检查后合并'
        : '合并负责人：先 fetch，再切到接收改动的分支，合入已发布的功能分支后 push';
    }
    return Object.hasOwn(catalog, name) ? '用法：git ' + catalog[name][1] : '输入命令、参数或文件名，按 Tab 自动补全';
  }

  /** 当前检出的分支是合并目标。远程有新进度时先获取，目标落后时先合入其上游。 */
  function recommendIntegration(state, current, upstream, add) {
    const target = state.head.branch;
    if (!target) return;
    const tracked = state.tracking[upstream];
    if (tracked && !ancestor(state, tracked, current)) {
      add('git merge ' + quote('origin/' + upstream), '先将远程已有的进度合入 ' + target);
      return;
    }
    for (const [branch, tip] of Object.entries(state.tracking)) {
      if (branch === target || branch === upstream || !Object.hasOwn(state.commits, tip) || ancestor(state, tip, current)) continue;
      add('git merge ' + quote('origin/' + branch), '确认后将 ' + branch + ' 合入当前分支 ' + target);
    }
  }

  /** 推荐随快照变化，只建议下一步；有冲突标记时不催促用户暂存或继续。 */
  function recommend(context) {
    const { state, files, scene } = context, result = [];
    const add = (command, description) => { if (!result.some(x => x.command === command)) result.push({ command, description }); };
    // 未跟踪文件也需要 add，但不属于可用普通 diff 查看或 restore 丢弃的未暂存改动。
    const changed = files.filter(f => f.unstaged || f.untracked || f.conflict), staged = files.some(f => f.staged);
    const op = state.pending, current = headId(state);
    if (op) {
      const hasMarkers = path => hasConflictMarkers(state.work[path]);
      const remainingMarkers = Object.keys(op.conflicts).some(hasMarkers);
      const ready = changed.filter(f => !hasMarkers(f.path));
      if (ready.length) add('git add ' + ready.map(f => quote(f.path)).join(' '), '检查解决结果后，将这些文件标记为已解决');
      if (!['stash', 'squash'].includes(op.type) && !op.unresolved.length && !changed.length && !remainingMarkers && (op.type !== 'cherry-pick' || staged)) add('git ' + op.type + ' --continue', '解决结果已暂存，继续完成本次操作');
      if (op.type === 'cherry-pick') add('git cherry-pick --skip', '若当前改动为空或不需要此提交，跳过当前摘取');
      add('git status', remainingMarkers || op.unresolved.length ? '先在文件区解决冲突，再暂存解决结果' : '核对解决状态与暂存内容');
      if (op.type === 'stash') add('git stash list', '恢复发生冲突，原 stash 记录仍保留；解决后 add 即可');
      else if (op.type === 'squash') add('git reset --hard HEAD', '放弃本次压缩合并，恢复暂存区和工作区到 HEAD');
      else add('git ' + op.type + ' --abort', '放弃本次操作，恢复开始前的仓库状态');
    } else if (changed.length || staged) {
      if (changed.length) add('git add ' + (changed.length <= 2 ? changed.map(f => quote(f.path)).join(' ') : '.'), '将工作区的改动放入暂存区');
      if (staged) {
        add('git commit -m "说明本次修改"', '暂存区已有改动，填写说明后创建提交');
        add('git diff --cached', '提交前检查暂存区相对 HEAD 的差异');
      } else if (changed.some(f => !f.untracked)) add('git diff', '检查已跟踪文件相对暂存区的差异');
      if (changed.length) add('git stash push -u -m "临时保存"', '暂时不提交时，保存改动后可切换分支');
      else if (staged) add('git restore --staged ' + quote(files.find(f => f.staged).path), '取消该文件暂存，保留工作区修改');
      add('git status', '确认哪些改动已暂存、哪些仍在工作区');
    } else {
      const upstream = state.head.branch ? state.upstreams[state.head.branch] : null, remote = upstream ? state.tracking[upstream] : undefined;
      const protectedPush = state.pullRequests?.protected && ['main', 'dev'].includes(upstream || state.head.branch);
      const stale = Object.keys(state.remote.branches).some(name => state.remote.branches[name] !== state.tracking[name]);
      if (stale) add('git fetch origin', '远程有新变化，先更新本地 origin/* 引用');
      if (protectedPush) {
        if (remote && !ancestor(state, remote, current)) add('git merge ' + quote('origin/' + upstream), '先同步已审核合入的上游历史');
        let branch = 'feature', suffix = 2;
        while (Object.hasOwn(state.branches, branch)) branch = 'feature-' + suffix++;
        add('git switch -c ' + quote(branch), '目标受保护，将当前提交保存在功能分支，推送后创建 PR');
      } else if (context.mode === 'integrator') {
        if (!stale) recommendIntegration(state, current, upstream, add);
      } else {
        if (remote && !ancestor(state, remote, current)) add('git pull --no-rebase origin ' + quote(upstream), '本地缺少远程历史，下载后合并');
        if (['branches', 'conflict'].includes(scene) && state.branches.bugFix && !ancestor(state, state.branches.bugFix, current)) add('git merge bugFix', '把 bugFix 的改动合并到当前分支');
        if (scene === 'rebase' && state.head.branch !== 'main' && !ancestor(state, state.branches.main, current)) add('git rebase main', '把当前分支的提交重放到 main 之上');
        if (scene === 'rescue' && state.head.branch === 'main' && state.branches.experiment && !ancestor(state, state.branches.experiment, current) && state.commits[current]?.tree['hello.txt'] !== state.commits[state.branches.experiment]?.tree['hello.txt']) add('git cherry-pick experiment', '仅摘取 experiment 最新提交中的问候修复');
        if (scene === 'reset' && state.commits[current]?.parents.length) add('git reset --soft HEAD~1', '只移动分支指针，观察改动保留在暂存区');
      }
      if (!protectedPush && remote && state.remote.branches[upstream] === remote && current !== remote && ancestor(state, remote, current)) add('git push', '本地有尚未推送的提交，同步到上游');
      else if (!protectedPush && state.head.branch && !upstream) add('git push -u origin ' + quote(state.head.branch), '发布当前分支并设置上游');
      if (state.stashes.length) add('git stash pop', '恢复最近一份临时改动；冲突时记录会保留');
      add('git log --oneline --graph --all', '观察提交历史与分支指向');
      add('git status', '查看当前分支、文件和同步状态');
      if (!protectedPush && (context.mode === 'remote' || (scene === 'basic' && context.mode !== 'integrator'))) add('git switch -c feature', '工作区干净，可以创建分支继续练习');
    }
    return result.slice(0, 4);
  }

  /** 组合框仅填入候选；只有用户提交表单才会执行命令。无候选时方向键交还历史浏览。 */
  class Controller {
    constructor(input, getContext) {
      this.input = input; this.getContext = getContext; this.items = []; this.active = -1; this.composing = false;
      const make = (tag, className, text) => { const el = document.createElement(tag); el.className = className; if (text) el.textContent = text; return el; };
      this.list = make('div', 'command-completions'); this.list.id = 'command-completions'; this.list.hidden = true; this.list.setAttribute('role', 'listbox'); this.list.setAttribute('aria-label', 'Git 命令补全候选');
      this.hint = make('div', 'command-assist-hint'); this.hint.id = 'command-assist-hint';
      this.live = make('span', 'sr-only'); this.live.setAttribute('role', 'status'); this.live.setAttribute('aria-live', 'polite');
      input.form.append(this.list, this.hint, this.live);
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', this.list.id); input.setAttribute('aria-expanded', 'false');
      input.setAttribute('aria-describedby', this.hint.id);
      input.addEventListener('input', () => { if (!this.composing) this.refresh(); });
      input.addEventListener('click', () => this.refresh());
      input.addEventListener('keyup', event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) this.refresh(); });
      input.addEventListener('focus', () => this.refresh());
      input.addEventListener('blur', () => this.close());
      input.addEventListener('compositionstart', () => { this.composing = true; this.close(); });
      input.addEventListener('compositionend', () => { this.composing = false; this.refresh(); });
      input.addEventListener('keydown', event => this.keydown(event));
      this.refresh(false);
    }

    refresh(show = true, force = false) {
      this.close(); this.hint.textContent = usage(this.input.value, this.getContext());
      if (!show || this.composing) return;
      this.items = complete(this.input.value, this.input.selectionStart ?? this.input.value.length, this.getContext(), force);
      if (!this.items.length) return;
      this.list.replaceChildren();
      this.items.forEach((item, i) => {
        const row = document.createElement('div'); row.className = 'completion-option'; row.id = 'command-option-' + i; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', 'false');
        const code = document.createElement('code'); code.textContent = item.label;
        const kind = document.createElement('span'); kind.className = 'completion-kind'; kind.textContent = item.kind;
        const detail = document.createElement('small'); detail.textContent = item.description;
        row.append(code, kind, detail); row.addEventListener('mousedown', event => event.preventDefault()); row.addEventListener('click', () => this.accept(i)); this.list.append(row);
      });
      const tip = document.createElement('div'); tip.className = 'completion-tip'; tip.textContent = 'Tab 补全 · ↑ ↓ 选择 · Enter 确认所选 · Esc 关闭'; this.list.append(tip);
      this.list.hidden = false; this.input.setAttribute('aria-expanded', 'true'); this.live.textContent = this.items.length + ' 个补全候选，可按 Tab 补全或方向键选择';
    }

    close() {
      this.items = []; this.active = -1; this.list.hidden = true; this.input.setAttribute('aria-expanded', 'false'); this.input.removeAttribute('aria-activedescendant'); this.live.textContent = '';
    }

    accept(index) {
      const item = this.items[index]; if (!item) return;
      this.input.value = item.value; this.input.focus(); this.input.setSelectionRange(item.start, item.end); this.refresh(false);
    }

    keydown(event) {
      if (this.composing || event.isComposing || event.keyCode === 229) return;
      if (event.ctrlKey && event.code === 'Space') { event.preventDefault(); this.refresh(true, true); return; }
      if (event.key === 'Escape' && this.items.length) { event.preventDefault(); this.close(); return; }
      if (event.key === 'Tab' && !event.shiftKey && this.items.length) { event.preventDefault(); this.accept(this.active < 0 ? 0 : this.active); return; }
      if (event.key === 'Enter' && this.active >= 0) { event.preventDefault(); this.accept(this.active); return; }
      if (['ArrowUp', 'ArrowDown'].includes(event.key) && this.items.length) {
        event.preventDefault();
        this.active = this.active < 0 ? (event.key === 'ArrowDown' ? 0 : this.items.length - 1) : (this.active + (event.key === 'ArrowDown' ? 1 : -1) + this.items.length) % this.items.length;
        [...this.list.querySelectorAll('[role="option"]')].forEach((row, i) => row.setAttribute('aria-selected', String(i === this.active)));
        const row = this.list.children[this.active]; this.input.setAttribute('aria-activedescendant', row.id); row.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  const api = { complete, recommend, usage, quote, Controller };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GitCommandAssist = api;
})(globalThis);
