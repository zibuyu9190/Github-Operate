(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const NODE_RADIUS = 18, LABEL_HEIGHT = 24, HEAD_LABEL_HEIGHT = 34;
  const LABEL_STACK_GAP = 22, LABEL_COL_GAP = 12;
  const BASE_STEP_X = 140, DEFAULT_PADDING_Y = 162;
  const DEFAULT_ZOOM = .95;
  const MIN_ZOOM = .6;
  const labelWidth = text => Math.max(56, [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 11 : 6.8), 18));
  // 本地分支预留星号宽度，切换 HEAD 只改变标识，不推动后续提交。
  const referenceWidth = ref => labelWidth(ref.text + (ref.key.startsWith('local:') && !ref.active ? '*' : ''));
  const element = (name, attrs = {}, text) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /** 取样只用于比较路径与障碍物；实际输出仍保留 SVG 曲线和圆角。 */
  function routePath(commands) {
    const segments = []; let point;
    const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    const include = p => {
      bounds.left = Math.min(bounds.left, p.x); bounds.right = Math.max(bounds.right, p.x);
      bounds.top = Math.min(bounds.top, p.y); bounds.bottom = Math.max(bounds.bottom, p.y);
    };
    for (const [type, ...values] of commands) {
      const controls = [];
      for (let i = 0; i < values.length; i += 2) controls.push({ x: values[i], y: values[i + 1] });
      if (type === 'M') { point = controls[0]; include(point); continue; }
      const curve = [point, ...controls], steps = type === 'L' ? 1 : 32;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps; let sample = curve;
        while (sample.length > 1) sample = sample.slice(1).map((p, j) => ({ x: sample[j].x * (1 - t) + p.x * t, y: sample[j].y * (1 - t) + p.y * t }));
        segments.push([point, sample[0]]); point = sample[0]; include(point);
      }
    }
    return { path: commands.map(([type, ...values]) => type + ' ' + values.join(' ')).join(' '), segments, bounds };
  }

  function throughBox([a, b], box) {
    let enter = 0, leave = 1;
    for (const axis of ['x', 'y']) {
      const delta = b[axis] - a[axis], low = box[axis], high = low + (axis === 'x' ? box.width : box.height);
      if (Math.abs(delta) < .001) { if (a[axis] < low || a[axis] > high) return false; }
      else {
        const first = (low - a[axis]) / delta, last = (high - a[axis]) / delta;
        enter = Math.max(enter, Math.min(first, last)); leave = Math.min(leave, Math.max(first, last));
        if (enter > leave) return false;
      }
    }
    return true;
  }

  /** 穿越和贴线分别计价；取样端点也参与检测，避免漏掉恰好位于曲线中点的交叉。 */
  function lineContact([a, b], [c, d]) {
    if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x) || Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) return 0;
    const cross = (x, y) => x.x * y.y - x.y * y.x, subtract = (x, y) => ({ x: x.x - y.x, y: x.y - y.y });
    const u = subtract(b, a), v = subtract(d, c), between = subtract(c, a), denominator = cross(u, v);
    if (Math.abs(denominator) < .001) {
      if (Math.abs(cross(between, u)) > .01) return 0;
      const length = Math.hypot(u.x, u.y); if (length < .001) return 0;
      const project = p => ((p.x - a.x) * u.x + (p.y - a.y) * u.y) / length;
      return Math.max(0, Math.min(length, Math.max(project(c), project(d))) - Math.max(0, Math.min(project(c), project(d))));
    }
    const t = cross(between, v) / denominator, s = cross(between, u) / denominator;
    return t >= -.001 && t <= 1.001 && s >= -.001 && s <= 1.001 ? -1 : 0;
  }

  function roundedRoute(points, maxRadius = 18) {
    const clean = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) > .5) clean.push(points[i]);
    }
    if (clean.length <= 2) return routePath([['M', clean[0].x, clean[0].y], ['L', clean[clean.length - 1].x, clean[clean.length - 1].y]]);
    const commands = [['M', clean[0].x, clean[0].y]];
    for (let i = 1; i < clean.length - 1; i++) {
      const before = clean[i - 1], point = clean[i], after = clean[i + 1];
      const incoming = Math.hypot(point.x - before.x, point.y - before.y), outgoing = Math.hypot(after.x - point.x, after.y - point.y);
      if (!incoming || !outgoing) continue;
      const radius = Math.min(maxRadius, incoming / 2, outgoing / 2);
      commands.push(['L', point.x + (before.x - point.x) * radius / incoming, point.y + (before.y - point.y) * radius / incoming]);
      commands.push(['Q', point.x, point.y, point.x + (after.x - point.x) * radius / outgoing, point.y + (after.y - point.y) * radius / outgoing]);
    }
    const end = clean[clean.length - 1]; commands.push(['L', end.x, end.y]);
    return routePath(commands);
  }

  /** 从后向前找每条支线最早参与的合并，让先汇合的兄弟分支相邻，未合并的分支留在外侧。 */
  function orderBranches(rows, entries) {
    const firstMerge = new Map(), siblings = new Map();
    for (const row of [...rows].reverse()) {
      for (const commit of row) {
        const next = commit.parents.length > 1 ? commit.order : firstMerge.get(commit.id);
        if (next !== undefined) {
          for (const parent of commit.parents) firstMerge.set(parent, Math.min(next, firstMerge.get(parent) ?? Infinity));
        }
        if (commit.parents.length !== 1) continue;
        const parent = commit.parents[0];
        if (!siblings.has(parent)) siblings.set(parent, []);
        siblings.get(parent).push(commit);
      }
    }
    for (const [parent, group] of siblings) {
      // 两条支线天然相邻。嵌套或多次强制合并已有独立的通道约束，保留这些偏移。
      if (group.length < 3 || !group.some(c => firstMerge.has(c.id))) continue;
      const sides = group.filter(c => entries.has(c.id)), side = sides[0];
      if (sides.length > 1 || (side && entries.get(side.id).get(parent) !== 1)) continue;
      const rank = c => c === side ? -1 : firstMerge.get(c.id) ?? Infinity;
      group.sort((a, b) => rank(a) - rank(b) || a.order - b.order);
      // 从中心向两侧展开，同一对合并父线保持相邻。强制合并时在主线两侧各留半格供直连。
      let top = side ? .5 : 0, bottom = top, above = true;
      group.forEach((commit, i) => {
        let offset = top;
        if (i > 0) {
          const sameMerge = firstMerge.has(commit.id) && rank(commit) === rank(group[i - 1]);
          if (!sameMerge) above = -top <= bottom;
          offset = above ? --top : ++bottom;
        }
        entries.set(commit.id, new Map([[parent, offset]]));
      });
    }
  }

  /** 图中同时区分本地已知对象与虚拟远程对象；箭头由子提交指向父提交。 */
  class CommitGraph {
    constructor(svg, onSelect) {
      this.svg = svg;
      this.onSelect = onSelect;
      this.previous = new Map();
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      this.setZoom(DEFAULT_ZOOM);
    }

    references(state) {
      const refs = [
        ...Object.entries(state.tags || {}).map(([name, tag]) => ({ key: 'tag:' + name, text: 'tag: ' + name, id: tag.id, color: '#fde68a' })),
        ...Object.entries(state.branches).map(([name, id]) => ({ key: 'local:' + name, text: name + (state.head.branch === name ? '*' : ''), id, active: state.head.branch === name, color: '#bae6fd' })),
        ...Object.entries(state.tracking).map(([name, id]) => ({ key: 'tracking:' + name, text: 'origin/' + name, id, color: '#e2e8f0', small: true })),
        ...Object.entries(state.remote.branches).filter(([name, id]) => state.tracking[name] !== id).map(([name, id]) => ({ key: 'remote:' + name, text: '远端/' + name, id, color: '#ddd6fe', small: true }))
      ];
      if (!state.head.branch) refs.unshift({ key: 'head', text: 'HEAD*', id: state.head.id, active: true });
      return refs;
    }

    /** 连续提交继承父通道；强制合并的侧线提前展开，排列只取决于提交拓扑。 */
    columns(rows) {
      const columns = new Map(), entries = new Map(), forced = new Set(), forks = new Map();
      const objects = new Map(rows.flat().map(commit => [commit.id, commit]));
      const ancestors = id => {
        const found = new Set(), pending = [id];
        while (pending.length) {
          const next = pending.pop(); if (found.has(next)) continue;
          found.add(next); pending.push(...objects.get(next).parents);
        }
        return found;
      };
      // 第一父提交已包含在侧线中时，同层没有两个节点，不能靠逐层排布识别分叉。
      // 按祖先集合给侧线独占的历史预留通道；嵌套合并累加，连续合并可复用通道。
      for (const commit of objects.values()) {
        if (commit.parents.length < 2) continue;
        const baseId = commit.parents[0], base = ancestors(baseId);
        for (const parent of commit.parents.slice(1)) {
          const side = ancestors(parent);
          if (!side.has(baseId)) continue;
          if (!forks.has(baseId)) forks.set(baseId, { merges: [], starts: new Map() });
          const { merges, starts } = forks.get(baseId);
          merges.push(commit.id);
          const lane = new Set([...side].filter(id => !base.has(id)));
          for (const id of lane) for (const from of objects.get(id).parents) if (!lane.has(from)) {
            if (!starts.has(id)) starts.set(id, new Set());
            starts.get(id).add(from);
          }
        }
      }
      // 重置后可能从同一基点再次合并。独立侧线分居两侧，合并点随各自父线居中，
      // 给跨层回连留出内侧空隙。单条侧线仍让合并点回到主线，嵌套分叉的偏移累加。
      for (const { merges, starts } of forks.values()) {
        const split = merges.length > 1 && starts.size > 1;
        if (!split) for (const id of merges) forced.add(id);
        const ids = [...starts.keys()].sort((a, b) => objects.get(a).order - objects.get(b).order);
        ids.forEach((id, index) => {
          const direction = split && index < Math.floor(ids.length / 2) ? -1 : 1;
          if (!entries.has(id)) entries.set(id, new Map());
          const offsets = entries.get(id);
          for (const from of starts.get(id)) offsets.set(from, (offsets.get(from) || 0) + direction);
        });
      }
      orderBranches(rows, entries);
      for (const row of rows) {
        const preferred = row.map(commit => {
          const parents = forced.has(commit.id) ? [commit.parents[0]] : commit.parents;
          const column = parents.length ? parents.reduce((sum, id) => sum + columns.get(id) + (entries.get(commit.id)?.get(id) || 0), 0) / parents.length : 0;
          return { commit, column };
        }).sort((a, b) => a.column - b.column || a.commit.order - b.commit.order);
        const blocks = [];
        // 减去序号后约束位置单调：只合并重叠区间，以最小平移保证相邻节点至少相隔一列。
        preferred.forEach((item, i) => {
          blocks.push({ start: i, end: i, sum: item.column - i, count: 1 });
          while (blocks.length > 1) {
            const right = blocks[blocks.length - 1], left = blocks[blocks.length - 2];
            if (left.sum / left.count <= right.sum / right.count) break;
            blocks.splice(-2, 2, { start: left.start, end: right.end, sum: left.sum + right.sum, count: left.count + right.count });
          }
        });
        for (const block of blocks) for (let i = block.start; i <= block.end; i++) columns.set(preferred[i].commit.id, block.sum / block.count + i);
      }
      return columns;
    }

    /** 计算单节点在节点坐标系下的相对标签排布（水平锚定只依赖引用结构，不因切换 HEAD 改变坐标）。 */
    planNodeLabels(commitId, group, col, minCol, maxCol, hasParents, hasChildren, isRemoteOnly) {
      if (!group.length) return [];
      const priority = ref => ref.key === 'head' ? 0 : ref.key.startsWith('local:') ? 1 : ref.key.startsWith('tag:') ? 2 : ref.key.startsWith('tracking:') ? 3 : 4;
      // 仅按稳定优先级和原顺序排序，避免切换 HEAD 引起标签水平换位而推动节点。
      const sorted = [...group].sort((a, b) => priority(a) - priority(b));
      const span = maxCol - minCol;
      const singleLane = span < .01;
      const isTop = !singleLane && col <= minCol + .01;
      const isBottom = !singleLane && col >= maxCol - .01;
      const aboveRefs = [], belowRefs = [];
      let maxStackAbove = 2, maxStackBelow = 2;
      if (isTop) {
        aboveRefs.push(...sorted);
      } else if (isBottom) {
        belowRefs.push(...sorted);
      } else if (singleLane) {
        sorted.forEach((ref, i) => (i % 2 === 0 ? aboveRefs : belowRefs).push(ref));
      } else {
        // 中间通道限制每侧最多 1 层，防止与上下通道标签或节点相撞。
        maxStackAbove = 1; maxStackBelow = 1;
        sorted.forEach((ref, i) => (i % 2 === 0 ? aboveRefs : belowRefs).push(ref));
      }

      const layoutSide = (sideRefs, above, maxStack) => {
        if (!sideRefs.length) return [];
        const cols = [];
        for (let i = 0; i < sideRefs.length; i += maxStack) cols.push(sideRefs.slice(i, i + maxStack));
        const colWidths = cols.map(colItems => Math.max(...colItems.map(referenceWidth)));
        const totalW = colWidths.reduce((sum, w) => sum + w, 0) + (cols.length - 1) * LABEL_COL_GAP;
        // 根节点多列/长标签向左延展，末端节点向右延展以避开左侧父连线区；短标签居中紧贴节点。
        const maxSingleW = Math.max(...colWidths);
        let startX = -totalW / 2;
        if (!hasParents && hasChildren && (cols.length > 1 || maxSingleW > BASE_STEP_X - 16)) {
          startX = -totalW + Math.min(colWidths[cols.length - 1] / 2, NODE_RADIUS);
        } else if (hasParents && !hasChildren && (cols.length > 1 || maxSingleW > BASE_STEP_X - 16)) {
          startX = -Math.min(colWidths[0] / 2, NODE_RADIUS);
        }

        const baseGap = (cols.length > 1 ? 64 : 62) + (above && isRemoteOnly && belowRefs.length > 0 ? 6 : 0);
        const placed = [];
        let cursorX = startX;
        cols.forEach((colItems, colIdx) => {
          const colW = colWidths[colIdx], centerX = cursorX + colW / 2;
          let prevEdgeY = null;
          colItems.forEach((ref, stackIdx) => {
            const width = referenceWidth(ref);
            const height = ref.active ? HEAD_LABEL_HEIGHT : LABEL_HEIGHT;
            const slotHeight = ref.key.startsWith('local:') || ref.key === 'head' ? HEAD_LABEL_HEIGHT : LABEL_HEIGHT;
            const dx = centerX - width / 2;
            let dy;
            if (stackIdx === 0) {
              dy = above ? -baseGap - height : baseGap;
              prevEdgeY = above ? dy : dy + height;
            } else {
              dy = above ? prevEdgeY - LABEL_STACK_GAP - height : prevEdgeY + LABEL_STACK_GAP;
              prevEdgeY = above ? dy : dy + height;
            }
            placed.push({
              ref, commitId, above, dx, dy, width, height,
              slotHeight, colIdx, colCount: cols.length, stackIdx,
              parentBox: stackIdx > 0 ? placed[placed.length - 1] : null
            });
          });
          cursorX += colW + LABEL_COL_GAP;
        });
        return placed;
      };

      return [
        ...layoutSide(aboveRefs, true, maxStackAbove),
        ...layoutSide(belowRefs, false, maxStackBelow)
      ];
    }

    /** 为相对标签构造防交叉短指针：第 0 层指节点，第 1 层短连到第 0 层外缘 5px 处。 */
    buildLabelPointer(item) {
      const { above, dx, dy, width, height, colIdx, colCount, stackIdx, parentBox } = item;
      const clampAnchor = (boxX, boxW) => Math.max(16, Math.min(boxW - 16, -boxX));
      if (stackIdx > 0 && parentBox) {
        // 尽量对准节点正上/正下方（或上下两框水平重叠区的中点），保持垂直短连线。
        const overlapLeft = Math.max(dx, parentBox.dx) + 12;
        const overlapRight = Math.min(dx + width, parentBox.dx + parentBox.width) - 12;
        const globalX = overlapLeft <= overlapRight
          ? Math.max(overlapLeft, Math.min(overlapRight, 0))
          : dx + width / 2;
        const localX = globalX - dx;
        const startY = above ? height : 0;
        const targetY = above ? parentBox.dy - 5 - dy : parentBox.dy + parentBox.height + 5 - dy;
        return routePath([['M', localX, startY], ['L', localX, targetY]]);
      }
      if (colCount === 1) {
        const localX = clampAnchor(dx, width);
        const startY = above ? height : 0;
        const targetY = (above ? -(NODE_RADIUS + 4) : NODE_RADIUS + 4) - dy;
        const targetX = -dx;
        if (Math.abs(localX - targetX) < .5) return routePath([['M', localX, startY], ['L', localX, targetY]]);
        const clearY = above ? height + 6 : -6;
        const ctrlY = (clearY + targetY) / 2;
        return routePath([['M', localX, startY], ['L', localX, clearY], ['C', localX, ctrlY, targetX, ctrlY, targetX, targetY]]);
      }
      // 多列第 0 层按列序从左到右映射到圆弧，先垂直离开 ±3px 膨胀盒再平滑汇向节点。
      const ratio = 2 * colIdx / (colCount - 1) - 1;
      const angle = ratio * 0.92; // 约 ±52°
      const targetX = Math.sin(angle) * (NODE_RADIUS + 4) - dx;
      const targetY = (above ? -Math.cos(angle) : Math.cos(angle)) * (NODE_RADIUS + 4) - dy;
      const localX = clampAnchor(dx, width);
      const startY = above ? height : 0;
      const clearY = above ? height + 6 : -6;
      const ctrlY = (clearY + targetY) / 2;
      return routePath([['M', localX, startY], ['L', localX, clearY], ['C', localX, ctrlY, targetX, ctrlY, targetX, targetY]]);
    }

    /** 时间从左向右，分支沿紧凑纵向通道展开；标签紧贴外侧居中，消除横向畸形留白。 */
    layout(state) {
      const objects = { ...state.remote.commits, ...state.commits };
      const commits = Object.values(objects).sort((a, b) => a.order - b.order);
      const depths = new Map(), rows = new Map(), positions = new Map();
      const childrenOf = new Map(commits.map(c => [c.id, []]));
      for (const commit of commits) for (const parent of commit.parents) if (childrenOf.has(parent)) childrenOf.get(parent).push(commit.id);

      const refs = this.references(state);
      const byCommit = new Map();
      for (const ref of refs) { if (!byCommit.has(ref.id)) byCommit.set(ref.id, []); byCommit.get(ref.id).push(ref); }

      const depth = id => {
        if (!depths.has(id)) depths.set(id, objects[id].parents.length ? 1 + Math.max(...objects[id].parents.map(depth)) : 0);
        return depths.get(id);
      };
      for (const commit of commits) { const d = depth(commit.id); if (!rows.has(d)) rows.set(d, []); rows.get(d).push(commit); }
      const layers = [...rows].sort((a, b) => a[0] - b[0]);
      const columns = this.columns(layers.map(([, row]) => row));
      const minColumn = Math.min(...columns.values()), maxColumn = Math.max(...columns.values());
      const columnSpan = maxColumn - minColumn;
      // 仅依拓扑通道跨度决定纵向间距，确保切换 HEAD、fetch、删除引用时 y 通道纹丝不动。
      // 2 通道外侧排标签中间净空；3 通道仅 1 条中间通道单侧伸入；4+ 通道需容纳相邻中间通道相向标签。
      const laneGap = columnSpan > 2.01 ? 224 : columnSpan > 1.01 ? 148 : 112;
      const paddingY = DEFAULT_PADDING_Y;
      const height = columnSpan < .01 ? paddingY * 2 : columnSpan * laneGap + paddingY * 2;
      const nodeY = id => paddingY + (columns.get(id) - minColumn) * laneGap;

      // 预排每个节点的相对标签，并基于 y 区间重叠检测计算最小无撞 x 坐标。
      const plannedByCommit = new Map();
      const remoteHintBelow = new Map();
      for (const commit of commits) {
        const isRemoteOnly = !Object.hasOwn(state.commits, commit.id);
        const items = this.planNodeLabels(
          commit.id, byCommit.get(commit.id) || [], columns.get(commit.id), minColumn, maxColumn,
          commit.parents.length > 0, childrenOf.get(commit.id).length > 0, isRemoteOnly
        );
        plannedByCommit.set(commit.id, items);
        const hasAbove = items.some(item => item.above), hasBelow = items.some(item => !item.above);
        remoteHintBelow.set(commit.id, isRemoteOnly && hasAbove && !hasBelow);
      }

      const placedBoxes = [];
      const layerX = new Map();
      for (let li = 0; li < layers.length; li++) {
        const [d, row] = layers[li];
        let x = li === 0 ? 60 : layerX.get(layers[li - 1][0]) + BASE_STEP_X;
        const currentRelative = [];
        for (const commit of row) {
          const y = nodeY(commit.id);
          currentRelative.push({ left: -NODE_RADIUS - 6, right: NODE_RADIUS + 6, top: y - NODE_RADIUS - 6, bottom: y + NODE_RADIUS + 6 });
          for (const item of plannedByCommit.get(commit.id)) {
            // 用稳定 slotHeight 做碰撞预估，避免切换 HEAD 改变高度引起 x 抖动。
            const top = item.above ? y + item.dy + item.height - item.slotHeight : y + item.dy;
            const bottom = top + item.slotHeight;
            currentRelative.push({ left: item.dx, right: item.dx + item.width, top, bottom });
            // 同一提交新增 dev 等引用后，标签指针可能伸入相邻层；一并预留走廊，避免穿过其他标签。
            const pointer = this.buildLabelPointer(item).bounds;
            currentRelative.push({
              left: item.dx + pointer.left - 4, right: item.dx + pointer.right + 4,
              top: y + item.dy + pointer.top - 4, bottom: y + item.dy + pointer.bottom + 4
            });
          }
        }
        // 检查所有已放置节点盒与标签盒，垂直重叠时保证水平间距 >= 18px。
        for (const box of currentRelative) {
          for (const prev of placedBoxes) {
            if (box.bottom + 8 > prev.top && box.top - 8 < prev.bottom) {
              x = Math.max(x, prev.right + 18 - box.left);
            }
          }
        }
        layerX.set(d, x);
        for (const box of currentRelative) {
          placedBoxes.push({ left: x + box.left, right: x + box.right, top: box.top, bottom: box.bottom });
        }
      }

      // 统一向右平移确保最左端节点和标签留在画布内，同时右侧贴合内容收紧留白。
      let minX = Infinity, maxX = -Infinity;
      for (const box of placedBoxes) { minX = Math.min(minX, box.left); maxX = Math.max(maxX, box.right); }
      const shiftX = minX < 24 ? 24 - minX : 0;
      const width = Math.max(460, maxX + shiftX + 28);
      for (const [d, row] of layers) {
        const x = layerX.get(d) + shiftX;
        for (const commit of row) positions.set(commit.id, { x, y: nodeY(commit.id) });
      }

      const labels = [];
      for (const commit of commits) {
        const point = positions.get(commit.id);
        for (const item of plannedByCommit.get(commit.id)) {
          const pointer = this.buildLabelPointer(item);
          labels.push({
            ref: item.ref, point, above: item.above,
            x: point.x + item.dx, y: point.y + item.dy,
            width: item.width, height: item.height, pointer
          });
        }
      }

      const edges = this.routeEdges(commits, positions, depths, labels, height, layers, layerX, shiftX);

      // 计算紧贴所有真实可见元素的紧致 viewBox，消除多余空白，使图形按缩放比例充分占满窗口。
      let vbLeft = Infinity, vbRight = -Infinity, vbTop = Infinity, vbBottom = -Infinity;
      const expand = (l, r, t, b) => {
        vbLeft = Math.min(vbLeft, l); vbRight = Math.max(vbRight, r);
        vbTop = Math.min(vbTop, t); vbBottom = Math.max(vbBottom, b);
      };
      for (const commit of commits) {
        const p = positions.get(commit.id);
        expand(p.x - NODE_RADIUS - 2, p.x + NODE_RADIUS + 2, p.y - NODE_RADIUS - 2, p.y + NODE_RADIUS + 2);
        if (!Object.hasOwn(state.commits, commit.id)) {
          const hintY = remoteHintBelow.get(commit.id) ? p.y + 31 : p.y - 26;
          expand(p.x - 28, p.x + 28, hintY - 10, hintY + 4);
        }
      }
      for (const label of labels) {
        expand(label.x - 2, label.x + label.width + 2, label.y - 2, label.y + label.height + 2);
        const pb = label.pointer.bounds;
        expand(label.x + pb.left - 4, label.x + pb.right + 4, label.y + pb.top - 4, label.y + pb.bottom + 4);
      }
      for (const edge of edges) {
        if (!edge.bounds) continue;
        expand(edge.bounds.left - 6, edge.bounds.right + 6, edge.bounds.top - 6, edge.bounds.bottom + 6);
      }
      const pad = 6;
      const viewBox = {
        x: vbLeft - pad,
        y: vbTop - pad,
        width: vbRight - vbLeft + pad * 2,
        height: vbBottom - vbTop + pad * 2
      };
      return { commits, objects, positions, width, height, viewBox, edges, labels, remoteHintBelow };
    }

    /** 先铺相邻层提交链，再为跨层边选路径；同通道直连居中对齐，跨通道走出舒展 S 曲线。 */
    routeEdges(commits, positions, depths, labels, height, layers, layerX, shiftX) {
      const edges = commits.flatMap(commit => commit.parents.map(parent => ({ commit: commit.id, parent, span: depths.get(commit.id) - depths.get(parent) })));
      const ports = (key, opposite) => {
        const groups = new Map(), offsets = new Map();
        for (const edge of edges) { if (!groups.has(edge[key])) groups.set(edge[key], []); groups.get(edge[key]).push(edge); }
        for (const group of groups.values()) {
          const selfPos = positions.get(group[0][key]);
          // 跨层线在近端通常更平缓，按出入角排序，避免仅按远端高度分配端口造成近端交叉。
          const slope = edge => {
            const other = positions.get(edge[opposite]);
            return (other.y - selfPos.y) / Math.abs(other.x - selfPos.x);
          };
          group.sort((a, b) => slope(a) - slope(b) || positions.get(a[opposite]).x - positions.get(b[opposite]).x);
          if (group.length === 1) {
            offsets.set(group[0], 0);
          } else if (group.length === 2) {
            const dy0 = positions.get(group[0][opposite]).y - selfPos.y;
            const dy1 = positions.get(group[1][opposite]).y - selfPos.y;
            // 同通道直连线保持居中 y=0，跨通道分叉/合入线在圆周外侧偏移 13px（端点间距 >= 13.5px）。
            if (Math.abs(dy0) < 1 && dy1 > 1) { offsets.set(group[0], 0); offsets.set(group[1], 13); }
            else if (Math.abs(dy1) < 1 && dy0 < -1) { offsets.set(group[0], -13); offsets.set(group[1], 0); }
            else { offsets.set(group[0], -9); offsets.set(group[1], 9); }
          } else if (group.length === 3) {
            offsets.set(group[0], -13); offsets.set(group[1], 0); offsets.set(group[2], 13);
          } else {
            group.forEach((edge, i) => offsets.set(edge, (2 * i / (group.length - 1) - 1) * 14));
          }
        }
        return offsets;
      };
      const starts = ports('commit', 'parent'), ends = ports('parent', 'commit');
      const obstacles = labels.map(label => ({ x: label.x - 5, y: label.y - 5, width: label.width + 10, height: label.height + 10 }));
      const nodeBoxes = [...positions].map(([id, point]) => ({ id, x: point.x - NODE_RADIUS - 6, y: point.y - NODE_RADIUS - 6, width: (NODE_RADIUS + 6) * 2, height: (NODE_RADIUS + 6) * 2 }));
      const routed = labels.map(label => ({
        bounds: { left: label.x + label.pointer.bounds.left, right: label.x + label.pointer.bounds.right, top: label.y + label.pointer.bounds.top, bottom: label.y + label.pointer.bounds.bottom },
        segments: label.pointer.segments.map(segment => segment.map(point => ({ x: point.x + label.x, y: point.y + label.y })))
      }));
      const depthIndex = new Map(layers.map(([d], i) => [d, i]));

      for (const edge of [...edges].sort((a, b) => a.span - b.span)) {
        const point = positions.get(edge.commit), to = positions.get(edge.parent), startOffset = starts.get(edge), endOffset = ends.get(edge);
        const start = { x: point.x - Math.sqrt((NODE_RADIUS + 1) ** 2 - startOffset ** 2), y: point.y + startOffset };
        const end = { x: to.x + Math.sqrt((NODE_RADIUS + 6) ** 2 - endOffset ** 2), y: to.y + endOffset };
        const blockers = [...obstacles, ...nodeBoxes.filter(box => box.id !== edge.commit && box.id !== edge.parent)];

        const candidates = [];
        if (Math.abs(start.y - end.y) < .5) {
          candidates.push({ route: routePath([['M', start.x, start.y], ['L', end.x, end.y]]), bonus: -25 });
        }
        // 平滑对称 S 曲线与不同拐点比例的贝塞尔曲线，让分支起落自然舒展。
        const dx = start.x - end.x;
        for (const pull of [.5, .38, .62]) {
          candidates.push({
            route: routePath([['M', start.x, start.y], ['C', start.x - dx * pull, start.y, end.x + dx * pull, end.y, end.x, end.y]]),
            bonus: pull === .5 ? -18 : -10
          });
        }
        for (const ratio of [.25, .75, .15, .85]) {
          const bend = end.x + dx * ratio;
          candidates.push({
            route: routePath([['M', start.x, start.y], ['C', bend, start.y, bend, end.y, end.x, end.y]]),
            bonus: -6
          });
        }

        // 存在障碍或跨多层时，增加圆角绕行候选，优先避开节点、标签和已有连线。
        const childIdx = depthIndex.get(depths.get(edge.commit));
        const parentIdx = depthIndex.get(depths.get(edge.parent));
        const prevX = childIdx > 0 ? layerX.get(layers[childIdx - 1][0]) + shiftX : end.x;
        const nextX = parentIdx + 1 < layers.length ? layerX.get(layers[parentIdx + 1][0]) + shiftX : start.x;
        const incoming = Math.max(end.x + 12, Math.min(start.x - 12, (prevX + point.x) / 2));
        const exit = Math.min(start.x - 12, Math.max(end.x + 12, (to.x + nextX) / 2));

        const lanes = new Set([start.y, end.y, (start.y + end.y) / 2, 14, height - 14]);
        for (const box of blockers) {
          for (const lane of [box.y - 14, box.y + box.height + 14]) if (lane >= 14 && lane <= height - 14) lanes.add(lane);
        }
        const xCorridors = edge.span > 1 ? [[incoming, exit], [start.x - 18, end.x + 18]] : [[(start.x + end.x) / 2, (start.x + end.x) / 2], [start.x - 16, end.x + 16]];
        for (const [inX, exX] of xCorridors) {
          if (inX < exX) continue;
          for (const lane of lanes) {
            candidates.push({
              route: roundedRoute([start, { x: inX, y: start.y }, { x: inX, y: lane }, { x: exX, y: lane }, { x: exX, y: end.y }, end], 18),
              bonus: 0
            });
          }
        }

        let best, bestScore = Infinity, bestCrossings = Infinity;
        for (const { route: candidate, bonus } of candidates) {
          const { left, right, top, bottom } = candidate.bounds;
          // 路径包围盒不相交时无需逐段比较；接触边界的候选仍按原规则计分。
          if (blockers.some(box => right >= box.x && left <= box.x + box.width && bottom >= box.y && top <= box.y + box.height &&
            candidate.segments.some(segment => throughBox(segment, box)))) continue;
          let score = candidate.segments.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0) + bonus, crossings = 0;
          for (const previous of routed) {
            if (right < previous.bounds.left || left > previous.bounds.right || bottom < previous.bounds.top || top > previous.bounds.bottom) continue;
            let crossing = false, overlap = 0;
            for (const segment of candidate.segments) for (const other of previous.segments) {
              const contact = lineContact(segment, other); crossing ||= contact < 0; overlap += Math.max(0, contact);
            }
            crossings += crossing ? 1 : 0; score += overlap * 8;
          }
          // 有无交叉优先于路径长度；不能为了少绕一段而穿过已经铺好的线。
          if (crossings < bestCrossings || crossings === bestCrossings && score < bestScore) { best = candidate; bestScore = score; bestCrossings = crossings; }
        }
        // 相邻层边已由层间留白保证可通行；保底仍保留正确父子关系。
        const selected = best || candidates[0].route; edge.path = selected.path; edge.bounds = selected.bounds; routed.push(selected);
      }
      return edges;
    }

    draw(state, options = {}) {
      this.state = state;
      const svg = this.svg, layout = this.layout(state), positions = layout.positions, vb = layout.viewBox;
      svg.replaceChildren(); svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${vb.height}`);
      const title = element('title', {}, 'Git 提交图。旧提交在左，新提交在右；箭头向左指向父提交，亮绿色标签表示当前分支。'); svg.append(title);
      const defs = element('defs');
      for (const [id, color, size] of [['parent-arrow', '#334155', 8], ['label-arrow', '#94a3b8', 6]]) {
        const marker = element('marker', { id, markerWidth: size, markerHeight: size, refX: size - 1, refY: size / 2, orient: 'auto', markerUnits: 'userSpaceOnUse' });
        marker.append(element('path', { d: `M0,0 L${size},${size / 2} L0,${size} Z`, fill: color })); defs.append(marker);
      }
      svg.append(defs);
      const head = state.head.branch ? state.branches[state.head.branch] : state.head.id;
      const reachable = new Set();
      const visit = id => { if (!id || reachable.has(id)) return; reachable.add(id); layout.objects[id].parents.forEach(visit); };
      [...Object.values(state.branches), ...Object.values(state.tracking), ...Object.values(state.remote.branches), ...Object.values(state.tags || {}).map(tag => tag.id), head].forEach(visit);
      for (const route of layout.edges) {
        const edge = element('path', { class: 'commit-edge', d: route.path, 'marker-end': 'url(#parent-arrow)' });
        if (!reachable.has(route.commit)) { edge.setAttribute('opacity', '.32'); edge.setAttribute('stroke-dasharray', '5 4'); }
        if (!Object.hasOwn(state.commits, route.commit)) edge.setAttribute('stroke-dasharray', '5 4');
        svg.append(edge);
      }
      for (const commit of layout.commits) {
        const point = positions.get(commit.id), local = Object.hasOwn(state.commits, commit.id);
        const orphan = !reachable.has(commit.id), active = commit.id === head;
        const group = element('g', { class: 'commit-node' + (orphan ? ' orphan' : '') + (!local ? ' remote-only' : '') + (options.animate && !this.previous.has(commit.id) ? ' new-node' : ''), transform: `translate(${point.x} ${point.y})`, tabindex: 0, role: 'button', 'aria-label': commit.id + ' ' + commit.message + (!local ? '，仅远程拥有' : '') });
        group.append(element('title', {}, commit.id + ' · ' + commit.message + (orphan ? '（失去引用的历史）' : '')));
        group.append(element('circle', { r: NODE_RADIUS, fill: active ? '#34d399' : orphan ? '#cbd5e1' : !local ? '#c4b5fd' : '#38bdf8' }));
        group.append(element('text', { 'text-anchor': 'middle', dy: 4 }, commit.id));
        group.append(element('text', { class: 'node-hash', y: layout.remoteHintBelow.get(commit.id) ? 31 : -26, 'text-anchor': 'middle' }, !local ? '仅在远程' : ''));
        const select = () => {
          svg.querySelectorAll('.node-selected').forEach(node => node.classList.remove('node-selected'));
          group.classList.add('node-selected'); this.onSelect(commit, !local);
        };
        group.addEventListener('click', select);
        group.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); select(); } });
        svg.append(group);
      }
      const tagPositions = new Map();
      for (const { ref, x, y, width, height, pointer } of layout.labels) {
        const previous = this.previousTags?.get(ref.key);
        // 引用目标和 HEAD 身份也算变化，不能只比较坐标：同位置切分支仍需提示。
        const changed = options.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches &&
          (!previous || previous.id !== ref.id || previous.active !== ref.active || previous.x !== x || previous.y !== y);
        const group = element('g', { class: 'branch-tag' + (changed ? ' changed-ref' : ''), 'data-ref': ref.key, transform: `translate(${x} ${y})` });
        group.append(element('path', { class: 'branch-pointer', d: pointer.path, 'marker-end': 'url(#label-arrow)' }));
        group.append(element('rect', { width, height, rx: 7, fill: ref.active ? '#34d399' : ref.color, 'stroke-dasharray': ref.small ? '4 2' : 'none' }));
        group.append(element('text', { x: width / 2, y: ref.active ? 14 : 16, 'text-anchor': 'middle' }, ref.text));
        if (ref.active) group.append(element('text', { class: 'head-caption', x: width / 2, y: 27, 'text-anchor': 'middle' }, state.head.branch ? 'HEAD' : '分离状态'));
        svg.append(group); tagPositions.set(ref.key, { x, y, id: ref.id, active: ref.active });
        if (changed) {
          // 慢速回放用线性淡入配合持续高亮，避免 ease-out 在开头就显得已经结束。
          group.animate([{ opacity: .35 }, { opacity: 1 }], { duration: options.animationDuration ?? 450, easing: options.animationDuration ? 'linear' : 'ease-out' });
        }
      }
      this.previous = positions; this.previousTags = tagPositions;
    }

    get canZoomIn() { return this.zoom < 1; }
    get canZoomOut() { return this.zoom > MIN_ZOOM; }

    /** 以当前画布完整容纳整图为 100%，SVG 随容器变化自动等比适应。 */
    setZoom(value) {
      this.fitted = false;
      this.zoom = Math.max(MIN_ZOOM, Math.min(1, value));
      this.svg.style.width = this.svg.style.height = this.zoom * 100 + '%';
    }

    fit() {
      this.setZoom(1);
      this.fitted = true;
    }
  }
  CommitGraph.DEFAULT_ZOOM = DEFAULT_ZOOM;
  root.CommitGraph = CommitGraph;
})(globalThis);
