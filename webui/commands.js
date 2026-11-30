/* 命令只解析为数据；不调用 Shell，也不解释脚本。浏览器与 Node 共用同一解析器。 */
(function (root) {
  'use strict';

  /** 保留引号内的空格，拒绝 Shell 连接符，避免把多条命令误当作一次练习。 */
  function tokenize(input) {
    if (input.length > 2000) throw new Error('命令过长，请控制在 2000 个字符内。');
    const tokens = [];
    let word = '', quote = '', started = false;
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quote) {
        if (ch === quote) quote = '';
        else if (ch === '\\' && quote === '"' && ['"', '\\'].includes(input[i + 1])) word += input[++i];
        else word += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch; started = true;
      } else if (/\s/.test(ch)) {
        if (started) { tokens.push(word); word = ''; started = false; }
      } else if (/[;&|`<>]/.test(ch)) {
        throw new Error('一次请输入一条 Git 命令；不支持管道、重定向或 Shell 连接符。');
      } else {
        word += ch; started = true;
      }
    }
    if (quote) throw new Error('引号没有闭合，请检查提交说明或文件名。');
    if (started) tokens.push(word);
    return tokens;
  }

  /** 完成全部参数检查后才交给引擎，未知选项不会被静默忽略。 */
  function parse(input) {
    const tokens = tokenize(input.trim());
    if (tokens[0] === 'git') tokens.shift();
    const name = tokens.shift(), a = tokens;
    const invalid = () => { throw new Error('暂不支持这种写法。请查看「命令手册」中的 ' + (name || 'Git') + ' 示例。'); };
    const plain = value => value && !value.startsWith('-');
    if (!name) throw new Error('请输入 Git 命令，例如 git status。');
    switch (name) {
      case 'status':
        if (a.length > 1 || (a.length && !['-s', '--short'].includes(a[0]))) invalid();
        return { name, short: a.length > 0 };
      case 'reflog': if (a.length && !(a.length === 1 && a[0] === '--oneline')) invalid(); return { name };
      case 'log': {
        let all = false, graph = false, oneline = false, limit = null;
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '--all' && !all) all = true;
          else if (a[i] === '--graph' && !graph) graph = true;
          else if (a[i] === '--oneline' && !oneline) oneline = true;
          else if (a[i] === '-n' && limit === null && /^[1-9]\d*$/.test(a[i + 1] || '')) {
            limit = Number(a[++i]);
            if (!Number.isSafeInteger(limit) || limit > 10000) invalid();
          } else if (/^-[1-9]\d*$/.test(a[i]) && limit === null) {
            limit = Number(a[i].slice(1));
            if (!Number.isSafeInteger(limit) || limit > 10000) invalid();
          } else invalid();
        }
        return { name, all, graph, oneline, limit };
      }
      case 'diff':
        if (a.length > 1 || (a.length && !['--cached', '--staged'].includes(a[0]))) invalid();
        return { name, cached: a.length > 0 };
      case 'show':
        if (a.length > 1 || a.some(x => !plain(x))) invalid();
        return { name, ref: a[0] || 'HEAD' };
      case 'remote':
        if (a.length > 1 || (a.length && a[0] !== '-v')) invalid();
        return { name, verbose: a.length > 0 };
      case 'restore': {
        let staged = false, source = null;
        const paths = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '--staged' && !staged) staged = true;
          else if (a[i].startsWith('--source=') && source === null) {
            const value = a[i].slice(9);
            if (!plain(value)) invalid();
            source = value;
          } else if (['--source', '-s'].includes(a[i]) && source === null && plain(a[i + 1])) {
            source = a[++i];
          } else if (plain(a[i])) paths.push(a[i]);
          else invalid();
        }
        if (!paths.length) invalid();
        return { name, staged, source, paths };
      }
      case 'stash': {
        const action = a[0] || 'push';
        if (['list', 'clear', 'pop', 'apply', 'drop'].includes(action)) {
          if (['list', 'clear'].includes(action) ? a.length !== 1 : a.length > 2 || (a[1] && !/^stash@\{\d+\}$/.test(a[1]))) invalid();
          return { name, action, index: a[1] ? Number(a[1].slice(7, -1)) : 0 };
        }
        if (action !== 'push') invalid();
        let includeUntracked = false, message = null;
        for (let i = 1; i < a.length; i++) {
          if (a[i] === '-u' && !includeUntracked) includeUntracked = true;
          else if (a[i] === '-m' && message === null && a[i + 1]?.trim()) message = a[++i];
          else invalid();
        }
        return { name, action, includeUntracked, message };
      }
      case 'add':
        if (a.length === 1 && ['-A', '--all'].includes(a[0])) return { name, mode: 'all', paths: ['.'] };
        if (a.length >= 1 && ['-u', '--update'].includes(a[0])) {
          const paths = a.slice(1);
          if (paths.some(x => !plain(x))) invalid();
          return { name, mode: 'update', paths };
        }
        if (!a.length || a.some(x => !plain(x))) invalid();
        return { name, paths: a };
      case 'rm': {
        const cached = a[0] === '--cached', paths = cached ? a.slice(1) : a;
        if (!paths.length || paths.some(x => !plain(x))) invalid();
        return { name, cached, paths };
      }
      case 'mv': if (a.length !== 2 || a.some(x => !plain(x))) invalid(); return { name, source: a[0], destination: a[1] };
      case 'commit': {
        let message = null, amend = false, all = false, noEdit = false;
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '--amend' && !amend) amend = true;
          else if (a[i] === '--no-edit' && !noEdit) noEdit = true;
          else if (a[i] === '-a' && !all) all = true;
          else if (['-m', '-am'].includes(a[i]) && message === null && a[i + 1]?.trim()) { if (a[i] === '-am') { if (all) invalid(); all = true; } message = a[++i]; }
          else invalid();
        }
        if ((message === null && !(amend && noEdit)) || (noEdit && (!amend || message !== null))) invalid();
        return { name, message, amend, all };
      }
      case 'tag': {
        if (!a.length || (a.length === 1 && a[0] === '-l')) return { name, action: 'list' };
        if (a[0] === '-d' && a.length === 2 && plain(a[1])) return { name, action: 'delete', tag: a[1] };
        if (a[0] === '-a') {
          if (!plain(a[1])) invalid();
          const rest = a.slice(2), m = rest.indexOf('-m');
          if (m < 0 || !rest[m + 1]?.trim() || rest.length !== (m === 0 ? 2 : 3) || m > 1 || (m === 1 && !plain(rest[0]))) invalid();
          return { name, action: 'create', tag: a[1], ref: m === 1 ? rest[0] : 'HEAD', message: rest[m + 1] };
        }
        if (a.length <= 2 && a.every(plain)) return { name, action: 'create', tag: a[0], ref: a[1] || 'HEAD' };
        return invalid();
      }
      case 'branch':
        if (!a.length) return { name, action: 'list' };
        if (a.every(x => ['-a', '-r', '-vv'].includes(x)) && new Set(a).size === a.length && !(a.includes('-a') && a.includes('-r'))) {
          return { name, action: 'list', all: a.includes('-a'), remotes: a.includes('-r'), verbose: a.includes('-vv') };
        }
        if (a.length <= 2 && a.every(plain)) return { name, action: 'create', branch: a[0], ref: a[1] || 'HEAD' };
        if (a[0] === '-m' && [2, 3].includes(a.length) && a.slice(1).every(plain)) return { name, action: 'rename', branch: a.length === 3 ? a[1] : null, target: a.at(-1) };
        if (a.length === 2 && ['-d', '-D'].includes(a[0]) && plain(a[1])) return { name, action: 'delete', branch: a[1], force: a[0] === '-D' };
        return invalid();
      case 'switch': case 'checkout':
        if (name === 'checkout' && a.includes('--')) {
          const separator = a.indexOf('--');
          if (separator > 1 || (separator === 1 && !plain(a[0])) || !a.slice(separator + 1).length || !a.slice(separator + 1).every(plain)) invalid();
          return { name, ref: separator ? a[0] : null, paths: a.slice(separator + 1) };
        }
        if (a[0] === '--detach' && (a.length === 1 || a.length === 2 && plain(a[1]))) return { name, ref: a[1] || 'HEAD', detach: true };
        if (a.length === 1 && (plain(a[0]) || a[0] === '-')) return { name, ref: a[0], create: false };
        if ([2, 3].includes(a.length) && a[0] === (name === 'switch' ? '-c' : '-b') && a.slice(1).every(plain)) {
          return { name, ref: a[1], startPoint: a[2] || null, create: true };
        }
        return invalid();
      case 'cherry-pick':
        if (a.length === 1 && ['--continue', '--abort', '--skip'].includes(a[0])) return { name, action: a[0].slice(2) };
        if (a.length && a.every(plain)) return { name, action: 'start', refs: a };
        return invalid();
      case 'merge': {
        if (a.length === 1 && ['--continue', '--abort'].includes(a[0])) return { name, action: a[0].slice(2) };
        let mode = null, message = null, ref = null;
        for (let i = 0; i < a.length; i++) {
          if (['--no-ff', '--ff-only', '--squash'].includes(a[i]) && mode === null) mode = a[i];
          else if (a[i] === '-m' && message === null && a[i + 1]?.trim()) message = a[++i];
          else if (plain(a[i]) && ref === null) ref = a[i];
          else invalid();
        }
        if (!ref || (message !== null && ['--squash', '--ff-only'].includes(mode))) invalid();
        return { name, action: 'start', ref, noFF: mode === '--no-ff', ffOnly: mode === '--ff-only', squash: mode === '--squash', message };
      }
      case 'rebase': case 'revert':
        if (a.length === 1 && ['--continue', '--abort'].includes(a[0])) return { name, action: a[0].slice(2) };
        if (a.length === 1 && plain(a[0])) return { name, action: 'start', ref: a[0] };
        return invalid();
      case 'reset': {
        const modes = a.filter(x => x.startsWith('-')), refs = a.filter(x => !x.startsWith('-'));
        if (modes.length > 1 || refs.length > 1 || modes.some(x => !['--soft', '--mixed', '--hard'].includes(x))) invalid();
        return { name, mode: (modes[0] || '--mixed').slice(2), ref: refs[0] || 'HEAD' };
      }
      case 'fetch': {
        let prune = false, remote = null;
        for (const item of a) {
          if (['--prune', '-p'].includes(item) && !prune) prune = true;
          else if (item === 'origin' && !remote) remote = item;
          else invalid();
        }
        return { name, prune };
      }
      case 'pull': {
        const options = a.filter(x => x.startsWith('-')), positional = a.filter(x => !x.startsWith('-'));
        if (options.length > 1 || options.some(x => !['--rebase', '--no-rebase', '--ff-only'].includes(x)) || positional.length > 2 || (positional.length && positional[0] !== 'origin')) invalid();
        return { name, branch: positional[1], rebase: options.includes('--rebase'), ffOnly: options.includes('--ff-only'), explicit: positional.length > 0 };
      }
      case 'push': {
        let setUpstream = false, deleteRemote = false, forceWithLease = false;
        const positional = [];
        for (const item of a) {
          if (['-u', '--set-upstream'].includes(item) && !setUpstream) setUpstream = true;
          else if (['--delete', '-d'].includes(item) && !deleteRemote) deleteRemote = true;
          else if (item === '--force-with-lease' && !forceWithLease) forceWithLease = true;
          else if (plain(item)) positional.push(item);
          else invalid();
        }
        if (positional.length > 2 || (positional.length && positional[0] !== 'origin')) invalid();
        if (deleteRemote && (setUpstream || forceWithLease || positional.length !== 2)) invalid();
        if (setUpstream && positional.length !== 2) invalid();
        return { name, branch: positional[1], setUpstream, deleteRemote, forceWithLease, explicit: positional.length > 0 };
      }
      default: throw new Error('教学版尚未支持 ' + name + '。请查看「命令手册」，已支持的命令可连续组合练习。');
    }
  }

  const api = { tokenize, parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GitCommands = api;
})(globalThis);
