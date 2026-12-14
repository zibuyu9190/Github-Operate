(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const NODE_RADIUS = 6.5;
  const LANE_STEP = 22;
  const RAIL_PAD_LEFT = 18;
  const RAIL_GAP = 10;
  const ID_WIDTH = 34;
  const ID_GAP = 8;
  const ROW_BASE_HEIGHT = 38;
  const ROW_HEAD_HEIGHT = 30;
  const TAG_HEIGHT = 20;
  const TAG_ROW_GAP = 5;
  const TAG_GAP = 6;
  const PAD_TOP = 8;
  const PAD_BOTTOM = 10;
  const PAD_RIGHT = 12;
  const MIN_LAYOUT_WIDTH = 340;
  const MAX_LAYOUT_WIDTH = 960;
  const DEFAULT_LAYOUT_WIDTH = 460;
  const DEFAULT_ZOOM = 1;
  const MIN_ZOOM = 0.6;
  const MAX_ZOOM = 1.4;

  // IDEA / VS Code Git Graph 风格高区分度分支轨道色板（白底高对比）
  const LANE_COLORS = ['#2563eb', '#ca8a04', '#7c3aed', '#0d9488', '#e11d48', '#ea580c'];
  const laneColor = lane => LANE_COLORS[((lane % LANE_COLORS.length) + LANE_COLORS.length) % LANE_COLORS.length];

  const charWidth = (ch, mono = false) => {
    const code = ch.charCodeAt(0);
    if (code > 255) return mono ? 11 : 12;
    return mono ? 6.6 : 6.8;
  };
  const measureText = (text, mono = false) => [...String(text || '')].reduce((sum, ch) => sum + charWidth(ch, mono), 0);
  const truncateText = (text, maxWidth) => {
    const source = String(text || '');
    if (maxWidth <= 20) return '';
    if (measureText(source) <= maxWidth) return source;
    let out = '', width = 0;
    const limit = maxWidth - 11;
    for (const ch of source) {
      const w = charWidth(ch);
      if (width + w > limit) break;
      out += ch;
      width += w;
    }
    return out + '…';
  };

  /** 计算单个引用胶囊的固定宽度，同一分支切换 HEAD 时保持宽度稳定。 */
  function measureRef(ref) {
    const labelW = measureText(ref.text, true);
    const badgeW = ref.active ? (ref.detached ? 44 : 34) : 0;
    const padX = ref.active ? 18 : 16;
    return Math.max(42, Math.ceil(labelW + badgeW + padX));
  }

  const element = (name, attrs = {}, text) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /** 纵向 IDEA / VS Code 风格提交历史图：新提交在上、旧提交在下，彩色轨线与同行标签清晰分离。 */
  class CommitGraph {
    constructor(svg, onSelect) {
      this.svg = svg;
      this.onSelect = onSelect;
      this.previous = new Map();
      this.previousTags = new Map();
      this.selectedId = null;
      this.zoom = DEFAULT_ZOOM;
      this.fitted = false;
      this._viewBox = null;
      this._lastWidth = 0;
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      this.setZoom(DEFAULT_ZOOM);
      this._observeResize();
    }

    _observeResize() {
      const parent = this.svg?.parentElement;
      if (!parent || typeof ResizeObserver !== 'function') return;
      this._resizeObserver = new ResizeObserver(() => {
        const width = parent.clientWidth || 0;
        if (!this.state || width < 100 || Math.abs(width - this._lastWidth) < 12) return;
        this.draw(this.state);
      });
      this._resizeObserver.observe(parent);
    }

    references(state) {
      const refs = [
        ...Object.entries(state.branches).map(([name, id]) => ({
          key: 'local:' + name,
          text: name + (state.head.branch === name ? '*' : ''),
          id,
          kind: 'local',
          active: state.head.branch === name,
          detached: false
        })),
        ...Object.entries(state.tags || {}).map(([name, tag]) => ({
          key: 'tag:' + name,
          text: 'tag: ' + name,
          id: tag.id,
          kind: 'tag',
          active: false,
          detached: false
        })),
        ...Object.entries(state.tracking).map(([name, id]) => ({
          key: 'tracking:' + name,
          text: 'origin/' + name,
          id,
          kind: 'tracking',
          small: true,
          active: false,
          detached: false
        })),
        ...Object.entries(state.remote.branches)
          .filter(([name, id]) => state.tracking[name] !== id)
          .map(([name, id]) => ({
            key: 'remote:' + name,
            text: '远端/' + name,
            id,
            kind: 'remote',
            small: true,
            active: false,
            detached: false
          }))
      ];
      if (!state.head.branch) {
        refs.unshift({
          key: 'head',
          text: 'HEAD*',
          id: state.head.id,
          kind: 'head',
          active: true,
          detached: true
        });
      }
      return refs;
    }

    /** 拓扑倒序：任意子提交严格位于其所有父提交上方，同层优先按 order 降序，不随 HEAD 切换抖动。 */
    orderCommits(objects) {
      const commits = Object.values(objects);
      const childCount = new Map(commits.map(c => [c.id, 0]));
      for (const commit of commits) {
        for (const parent of commit.parents) {
          if (childCount.has(parent)) childCount.set(parent, childCount.get(parent) + 1);
        }
      }
      const ready = commits.filter(c => childCount.get(c.id) === 0);
      const ordered = [];
      while (ready.length) {
        ready.sort((a, b) => b.order - a.order || a.id.localeCompare(b.id));
        const current = ready.shift();
        ordered.push(current);
        for (const parentId of current.parents) {
          if (!childCount.has(parentId)) continue;
          const remaining = childCount.get(parentId) - 1;
          childCount.set(parentId, remaining);
          if (remaining === 0) ready.push(objects[parentId]);
        }
      }
      return ordered;
    }

    /**
     * 自底向上（按历史生长顺序）分配轨道列号，并用行区间防碰撞保证绝不穿过中间节点：
     * - 连续历史继承父轨道，已有提交不因新分支或切换 HEAD 左右互换；
     * - --no-ff 强制合并的侧线独占外侧轨道，合并提交回到第一父提交所在主轨。
     */
    assignLanes(ordered, objects) {
      const rowOf = new Map(ordered.map((c, idx) => [c.id, idx]));
      const ancestors = id => {
        const found = new Set(), pending = [id];
        while (pending.length) {
          const next = pending.pop();
          if (found.has(next) || !objects[next]) continue;
          found.add(next);
          pending.push(...objects[next].parents);
        }
        return found;
      };

      // 检测 --no-ff 强制合并（第一父提交已位于侧线祖先中），为侧线入口预留向外偏移。
      const sideOffsets = new Map();
      const forcedMerges = new Set();
      for (const commit of ordered) {
        if (commit.parents.length < 2) continue;
        const base = ancestors(commit.parents[0]);
        for (const parent of commit.parents.slice(1)) {
          const side = ancestors(parent);
          if (!side.has(commit.parents[0])) continue;
          forcedMerges.add(commit.id);
          const laneSet = new Set([...side].filter(id => !base.has(id)));
          for (const id of laneSet) {
            for (const from of objects[id].parents) {
              if (laneSet.has(from)) continue;
              if (!sideOffsets.has(id)) sideOffsets.set(id, new Map());
              const map = sideOffsets.get(id);
              map.set(from, (map.get(from) || 0) + 1);
            }
          }
        }
      }

      const lanes = new Map();
      // 记录每条轨道已放置的节点行集合与已占用的边行区间，防止不同支线在同一轨道撞点。
      const laneNodes = new Map(); // lane -> Set<row>
      const laneSpans = new Map(); // lane -> Array<[topRow, bottomRow, ownerId]>
      const parentUsedLane = new Map(); // parentId -> Set<lane>

      const isLaneFreeForNode = (lane, row) => {
        const nodes = laneNodes.get(lane);
        if (nodes?.has(row)) return false;
        const spans = laneSpans.get(lane);
        if (spans) {
          for (const [top, bottom] of spans) {
            if (row > top && row < bottom) return false;
          }
        }
        return true;
      };

      const isLaneFreeForSpan = (lane, topRow, bottomRow) => {
        const nodes = laneNodes.get(lane);
        if (nodes) {
          for (const r of nodes) {
            if (r > topRow && r < bottomRow) return false;
          }
        }
        const spans = laneSpans.get(lane);
        if (spans) {
          for (const [t, b] of spans) {
            if (Math.max(topRow, t) < Math.min(bottomRow, b)) return false;
          }
        }
        return true;
      };

      const reserveNode = (lane, row) => {
        if (!laneNodes.has(lane)) laneNodes.set(lane, new Set());
        laneNodes.get(lane).add(row);
      };

      const reserveSpan = (lane, topRow, bottomRow) => {
        if (bottomRow - topRow <= 0) return;
        if (!laneSpans.has(lane)) laneSpans.set(lane, []);
        laneSpans.get(lane).push([topRow, bottomRow]);
      };

      // 按历史生长顺序（order 升序）逐个确定轨道，保证旧提交位置稳定。
      const chronological = [...ordered].sort((a, b) => a.order - b.order);
      for (const commit of chronological) {
        const row = rowOf.get(commit.id);
        const firstParent = commit.parents[0];
        let preferred = 0;
        if (firstParent !== undefined && lanes.has(firstParent)) {
          const parentLane = lanes.get(firstParent);
          const offset = sideOffsets.get(commit.id)?.get(firstParent) || 0;
          preferred = parentLane + offset;
          // 同一父提交已有子提交继承其轨道时，新分叉自然向右让出轨道。
          const used = parentUsedLane.get(firstParent);
          if (!forcedMerges.has(commit.id) && offset === 0 && used?.has(preferred)) {
            preferred += 1;
          }
        }

        // 若某轨道与自身位置或与第一父提交间的竖直区间冲突，则顺移到右侧最近可用轨道。
        const parentRow = firstParent !== undefined ? rowOf.get(firstParent) : null;
        let chosen = preferred;
        while (
          !isLaneFreeForNode(chosen, row) ||
          (parentRow !== null && chosen === lanes.get(firstParent) && !isLaneFreeForSpan(chosen, row, parentRow))
        ) {
          chosen++;
        }

        lanes.set(commit.id, chosen);
        reserveNode(chosen, row);
        if (firstParent !== undefined) {
          if (!parentUsedLane.has(firstParent)) parentUsedLane.set(firstParent, new Set());
          parentUsedLane.get(firstParent).add(chosen);
          if (chosen === lanes.get(firstParent)) {
            reserveSpan(chosen, row, parentRow);
          }
        }
      }

      // 为每条边确定专属竖直走廊列（跨多行且起止异列时保证走廊内无任何中间节点）。
      const edgeCorridors = new Map();
      const allEdges = [];
      for (const commit of ordered) {
        const r1 = rowOf.get(commit.id), c1 = lanes.get(commit.id);
        commit.parents.forEach((parentId, parentIndex) => {
          if (!rowOf.has(parentId)) return;
          const r2 = rowOf.get(parentId), c2 = lanes.get(parentId);
          allEdges.push({ commit: commit.id, parent: parentId, parentIndex, r1, r2, c1, c2, span: r2 - r1 });
        });
      }

      // 先登记所有同列边，再为跨列边选择最近且无节点阻挡的走廊。
      for (const edge of allEdges) {
        if (edge.c1 === edge.c2) {
          edgeCorridors.set(edge, edge.c1);
          reserveSpan(edge.c1, edge.r1, edge.r2);
        }
      }
      for (const edge of allEdges) {
        if (edge.c1 === edge.c2) continue;
        if (edge.span <= 1) {
          edgeCorridors.set(edge, edge.c2);
          continue;
        }
        // 向右展开优先走目标轨道 c2，向左汇合优先走起始轨道 c1；若走廊有节点阻挡则找最近无冲突列。
        const candidates = edge.c2 > edge.c1 ? [edge.c2, edge.c1] : [edge.c1, edge.c2];
        let corridor = null;
        for (const candidate of candidates) {
          if (isLaneFreeForSpan(candidate, edge.r1, edge.r2)) {
            corridor = candidate;
            break;
          }
        }
        if (corridor === null) {
          let probe = Math.max(edge.c1, edge.c2) + 1;
          while (!isLaneFreeForSpan(probe, edge.r1, edge.r2)) probe++;
          corridor = probe;
        }
        edgeCorridors.set(edge, corridor);
        reserveSpan(corridor, edge.r1, edge.r2);
      }

      let maxLane = 0;
      for (const col of lanes.values()) maxLane = Math.max(maxLane, col);
      for (const col of edgeCorridors.values()) maxLane = Math.max(maxLane, col);

      return { lanes, edgeCorridors, allEdges, laneCount: maxLane + 1 };
    }

    /** 构造美观平滑的纵向轨线路径：同列直连、跨列平滑贝塞尔曲线，端口在圆周外缘分离不压点。 */
    buildEdgePath(edge, corridor, laneX, yOf, startPort, endPort) {
      const x1 = laneX(edge.c1), y1 = yOf(edge.commit);
      const x2 = laneX(edge.c2), y2 = yOf(edge.parent);
      const rStart = NODE_RADIUS + 1.5;
      const rEnd = NODE_RADIUS + 4.5;

      const sx = x1 + startPort.dx * rStart;
      const sy = y1 + startPort.dy * rStart;
      const ex = x2 + endPort.dx * rEnd;
      const ey = y2 + endPort.dy * rEnd;

      // 同列直连
      if (edge.c1 === edge.c2 && corridor === edge.c1) {
        return `M ${sx} ${sy} L ${ex} ${ey}`;
      }

      const cx = laneX(corridor);
      // 相邻行跨列：直接一段优雅的 S 型贝塞尔曲线
      if (edge.span <= 1) {
        const midY = (sy + ey) / 2;
        return `M ${sx} ${sy} C ${sx} ${midY} ${ex} ${midY} ${ex} ${ey}`;
      }

      const turn = Math.min(26, (ey - sy) / 2);
      const easeIn = Math.min(10, turn * 0.45);
      // 从起点直接进入目标列走廊（如合并提交向右侧分支展开）：先拐后直下
      if (corridor === edge.c2) {
        const bendY = sy + turn;
        const c1y = sy + turn * 0.55;
        const c2y = bendY - turn * 0.45;
        if (Math.abs(ex - cx) < 0.1) {
          return `M ${sx} ${sy} C ${sx} ${c1y} ${cx} ${c2y} ${cx} ${bendY} L ${ex} ${ey}`;
        }
        const preEndY = Math.max(bendY, ey - easeIn);
        return `M ${sx} ${sy} C ${sx} ${c1y} ${cx} ${c2y} ${cx} ${bendY} L ${cx} ${preEndY} Q ${cx} ${ey - easeIn * 0.35} ${ex} ${ey}`;
      }
      // 沿起始列直下，再在进入父提交前平滑汇入（如侧线汇回主线）：先直下后拐
      if (corridor === edge.c1) {
        const bendY = ey - turn;
        const c1y = bendY + turn * 0.45;
        const c2y = ey - turn * 0.55;
        if (Math.abs(sx - cx) < 0.1) {
          return `M ${sx} ${sy} L ${cx} ${bendY} C ${cx} ${c1y} ${ex} ${c2y} ${ex} ${ey}`;
        }
        const postStartY = Math.min(bendY, sy + easeIn);
        return `M ${sx} ${sy} Q ${cx} ${sy + easeIn * 0.35} ${cx} ${postStartY} L ${cx} ${bendY} C ${cx} ${c1y} ${ex} ${c2y} ${ex} ${ey}`;
      }
      // 独立外侧走廊（复杂多分支跨多行避让）：顶部出轨 → 垂直下行 → 底部归轨
      const topBendY = sy + turn;
      const botBendY = ey - turn;
      return [
        `M ${sx} ${sy}`,
        `C ${sx} ${sy + turn * 0.55} ${cx} ${topBendY - turn * 0.45} ${cx} ${topBendY}`,
        `L ${cx} ${botBendY}`,
        `C ${cx} ${botBendY + turn * 0.45} ${ex} ${ey - turn * 0.55} ${ex} ${ey}`
      ].join(' ');
    }

    /** 计算整张纵向提交图的坐标、行高、轨线路径与流式防撞标签。 */
    layout(state) {
      const objects = { ...state.remote.commits, ...state.commits };
      const commits = this.orderCommits(objects);
      const refs = this.references(state);
      const byCommit = new Map();
      const priority = ref => (ref.key === 'head' ? 0 : ref.kind === 'local' ? 1 : ref.kind === 'tag' ? 2 : ref.kind === 'tracking' ? 3 : 4);
      for (const ref of refs) {
        if (!byCommit.has(ref.id)) byCommit.set(ref.id, []);
        byCommit.get(ref.id).push(ref);
      }
      for (const list of byCommit.values()) list.sort((a, b) => priority(a) - priority(b));

      const { lanes, edgeCorridors, allEdges, laneCount } = this.assignLanes(commits, objects);
      const railWidth = RAIL_PAD_LEFT + Math.max(1, laneCount) * LANE_STEP + RAIL_GAP;
      const infoX = railWidth;
      const msgX = infoX + ID_WIDTH + ID_GAP;

      // 依容器实际宽度自适应排布并预留滚动条与边距余量；无真实 DOM 时使用默认左栏舒适宽度。
      const containerW = this.svg?.parentElement?.clientWidth || 0;
      let layoutWidth = containerW >= 260
        ? Math.max(MIN_LAYOUT_WIDTH, Math.min(MAX_LAYOUT_WIDTH, containerW - 14))
        : DEFAULT_LAYOUT_WIDTH;

      // 确保哪怕单个超长分支名也完整容纳在画布宽度内，绝不越界。
      let maxSingleRefW = 0;
      for (const ref of refs) maxSingleRefW = Math.max(maxSingleRefW, measureRef(ref));
      layoutWidth = Math.max(layoutWidth, infoX + maxSingleRefW + PAD_RIGHT, msgX + 120 + PAD_RIGHT);

      const positions = new Map();
      const rowMetrics = new Map();
      const labels = [];
      let cursorY = PAD_TOP;

      for (const commit of commits) {
        const lane = lanes.get(commit.id);
        const cx = RAIL_PAD_LEFT + lane * LANE_STEP;
        const commitRefs = byCommit.get(commit.id) || [];
        const local = Object.hasOwn(state.commits, commit.id);
        const remoteBadgeW = local ? 0 : 48;
        const measuredRefs = commitRefs.map(ref => ({ ref, width: measureRef(ref) }));
        const refsInlineW = measuredRefs.reduce((sum, item) => sum + item.width, 0) + Math.max(0, measuredRefs.length - 1) * TAG_GAP;
        const msgNaturalW = measureText(commit.message);
        const minMsgReserve = Math.min(msgNaturalW + 10, 148);
        const inlineMaxRefsW = layoutWidth - PAD_RIGHT - (msgX + minMsgReserve + remoteBadgeW + (remoteBadgeW ? 6 : 0) + 10);

        const rowTop = cursorY;
        const cy = rowTop + ROW_BASE_HEIGHT / 2;
        positions.set(commit.id, { x: cx, y: cy });

        let rowHeight = ROW_BASE_HEIGHT;
        let msgMaxW = layoutWidth - PAD_RIGHT - msgX - remoteBadgeW - (remoteBadgeW ? 6 : 0);

        if (measuredRefs.length > 0 && refsInlineW <= inlineMaxRefsW) {
          // 1~2 个短标签直接与提交说明同行右对齐（贴近 IDEA Git Log 视觉）
          msgMaxW = Math.max(60, layoutWidth - PAD_RIGHT - refsInlineW - 10 - msgX - remoteBadgeW - (remoteBadgeW ? 6 : 0));
          let rx = layoutWidth - PAD_RIGHT - refsInlineW;
          const ry = Math.round(cy - TAG_HEIGHT / 2);
          for (const item of measuredRefs) {
            labels.push({
              ref: item.ref,
              commitId: commit.id,
              point: { x: cx, y: cy },
              x: rx,
              y: ry,
              width: item.width,
              height: TAG_HEIGHT
            });
            rx += item.width + TAG_GAP;
          }
        } else if (measuredRefs.length > 0) {
          // 多标签或超长分支名：主行完整显示提交说明，标签区在其正下方自动换行排列，零重叠、零挤压。
          const wrapLeft = infoX;
          const wrapRight = layoutWidth - PAD_RIGHT;
          let rx = wrapLeft;
          let ry = rowTop + ROW_HEAD_HEIGHT;
          let rowsUsed = 1;
          for (const item of measuredRefs) {
            if (rx > wrapLeft && rx + item.width > wrapRight) {
              rx = wrapLeft;
              ry += TAG_HEIGHT + TAG_ROW_GAP;
              rowsUsed++;
            }
            labels.push({
              ref: item.ref,
              commitId: commit.id,
              point: { x: cx, y: cy },
              x: rx,
              y: ry,
              width: item.width,
              height: TAG_HEIGHT
            });
            rx += item.width + TAG_GAP;
          }
          rowHeight = ROW_HEAD_HEIGHT + rowsUsed * TAG_HEIGHT + (rowsUsed - 1) * TAG_ROW_GAP + 8;
        }

        const displayMsg = truncateText(commit.message, msgMaxW);
        rowMetrics.set(commit.id, {
          top: rowTop,
          height: rowHeight,
          cx,
          cy,
          lane,
          infoX,
          msgX,
          displayMsg,
          remoteBadgeX: !local ? msgX + Math.min(measureText(displayMsg), msgMaxW) + 8 : null
        });
        cursorY += rowHeight;
      }

      const height = Math.max(76, cursorY + PAD_BOTTOM);
      const laneX = col => RAIL_PAD_LEFT + col * LANE_STEP;
      const yOf = id => positions.get(id).y;

      // 计算端口偏移：同列边居中进出，跨列分叉/汇入从圆周左右侧角进出，绝不叠线。
      const startPorts = new Map();
      const endPorts = new Map();
      const outgoingByCommit = new Map();
      const incomingByParent = new Map();
      for (const edge of allEdges) {
        if (!outgoingByCommit.has(edge.commit)) outgoingByCommit.set(edge.commit, []);
        outgoingByCommit.get(edge.commit).push(edge);
        if (!incomingByParent.has(edge.parent)) incomingByParent.set(edge.parent, []);
        incomingByParent.get(edge.parent).push(edge);
      }

      for (const group of outgoingByCommit.values()) {
        for (const edge of group) {
          const targetCol = edgeCorridors.get(edge);
          if (group.length === 1 || targetCol === edge.c1) {
            startPorts.set(edge, { dx: 0, dy: 1 });
          } else if (targetCol > edge.c1) {
            startPorts.set(edge, { dx: 0.8, dy: 0.6 });
          } else {
            startPorts.set(edge, { dx: -0.8, dy: 0.6 });
          }
        }
      }
      for (const group of incomingByParent.values()) {
        for (const edge of group) {
          const fromCol = edge.span <= 1 ? edge.c1 : edgeCorridors.get(edge);
          if (group.length === 1 || fromCol === edge.c2) {
            endPorts.set(edge, { dx: 0, dy: -1 });
          } else if (fromCol > edge.c2) {
            endPorts.set(edge, { dx: 0.8, dy: -0.6 });
          } else {
            endPorts.set(edge, { dx: -0.8, dy: -0.6 });
          }
        }
      }

      const edges = allEdges.map(edge => {
        const corridor = edgeCorridors.get(edge);
        const colorLane = edge.c1 !== edge.c2 ? Math.max(edge.c1, edge.c2) : edge.c1;
        return {
          commit: edge.commit,
          parent: edge.parent,
          lane: colorLane,
          corridor,
          path: this.buildEdgePath(edge, corridor, laneX, yOf, startPorts.get(edge), endPorts.get(edge))
        };
      });

      const viewBox = { x: 0, y: 0, width: layoutWidth, height };
      return { commits, objects, positions, lanes, rowMetrics, width: layoutWidth, height, viewBox, edges, labels, laneCount };
    }

    draw(state, options = {}) {
      this.state = state;
      const svg = this.svg;
      this._lastWidth = svg.parentElement?.clientWidth || 0;
      const layout = this.layout(state);
      const { positions, viewBox: vb, rowMetrics } = layout;
      if (this.selectedId && !layout.objects[this.selectedId]) this.selectedId = null;
      this._viewBox = vb;

      svg.replaceChildren();
      svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${vb.height}`);
      this._applySize();

      svg.append(element('title', {}, 'Git 纵向提交图。新提交在上，旧提交在下；左侧彩色轨线表示分支与合并，右侧胶囊表示分支、标签与远程引用。'));

      const defs = element('defs');
      const marker = element('marker', {
        id: 'parent-arrow',
        markerWidth: 5.5,
        markerHeight: 5.5,
        refX: 4.8,
        refY: 2.75,
        orient: 'auto',
        markerUnits: 'userSpaceOnUse'
      });
      marker.append(element('path', { d: 'M0,0.4 L5.5,2.75 L0,5.1 Z', fill: '#64748b' }));
      defs.append(marker);
      svg.append(defs);

      const head = state.head.branch ? state.branches[state.head.branch] : state.head.id;
      const reachable = new Set();
      const visit = id => {
        if (!id || reachable.has(id) || !layout.objects[id]) return;
        reachable.add(id);
        layout.objects[id].parents.forEach(visit);
      };
      [
        ...Object.values(state.branches),
        ...Object.values(state.tracking),
        ...Object.values(state.remote.branches),
        ...Object.values(state.tags || {}).map(tag => tag.id),
        head
      ].forEach(visit);

      // 1. 底层行分割线与行交互热区（保证点击整行任意位置都可选中该提交，视觉像 IDEA Log）
      const rowsLayer = element('g', { class: 'graph-rows-layer' });
      const edgesLayer = element('g', { class: 'graph-edges-layer' });
      const nodesLayer = element('g', { class: 'graph-nodes-layer' });
      const tagsLayer = element('g', { class: 'graph-tags-layer' });
      svg.append(rowsLayer, edgesLayer, nodesLayer, tagsLayer);

      // 绘制轨道连线
      for (const route of layout.edges) {
        const orphan = !reachable.has(route.commit);
        const remoteOnly = !Object.hasOwn(state.commits, route.commit);
        const color = orphan ? '#94a3b8' : remoteOnly ? '#8b5cf6' : laneColor(route.lane);
        const attrs = {
          class: 'commit-edge',
          d: route.path,
          stroke: color,
          'marker-end': 'url(#parent-arrow)'
        };
        if (orphan) {
          attrs.opacity = '.38';
          attrs['stroke-dasharray'] = '4 3';
        } else if (remoteOnly) {
          attrs['stroke-dasharray'] = '4 3';
        }
        edgesLayer.append(element('path', attrs));
      }

      // 绘制每个提交行与节点圆点
      layout.commits.forEach((commit, index) => {
        const point = positions.get(commit.id);
        const metric = rowMetrics.get(commit.id);
        const local = Object.hasOwn(state.commits, commit.id);
        const orphan = !reachable.has(commit.id);
        const active = commit.id === head;
        const isMerge = commit.parents.length >= 2;
        const dotColor = active ? '#10b981' : orphan ? '#94a3b8' : !local ? '#8b5cf6' : laneColor(metric.lane);

        // 柔和的行底部分隔线
        if (index < layout.commits.length - 1) {
          rowsLayer.append(element('line', {
            class: 'commit-row-divider',
            x1: 6,
            x2: layout.width - 6,
            y1: metric.top + metric.height,
            y2: metric.top + metric.height
          }));
        }

        const isNew = options.animate && !this.previous.has(commit.id);
        const isSelected = this.selectedId === commit.id;
        const group = element('g', {
          class: 'commit-node'
            + (active ? ' is-head' : '')
            + (isMerge ? ' is-merge' : '')
            + (orphan ? ' orphan' : '')
            + (!local ? ' remote-only' : '')
            + (isNew ? ' new-node' : '')
            + (isSelected ? ' node-selected' : ''),
          'data-commit': commit.id,
          transform: `translate(${point.x} ${point.y})`,
          tabindex: 0,
          role: 'button',
          'aria-label': commit.id + ' ' + commit.message + (!local ? '，仅远程拥有' : '')
        });
        group.append(element('title', {}, commit.id + ' · ' + commit.message + (orphan ? '（失去引用的历史）' : !local ? '（仅远程拥有）' : '')));

        // 整行交互背景（相对节点原点定位）
        group.append(element('rect', {
          class: 'commit-row-bg',
          x: 4 - point.x,
          y: metric.top - point.y + 1,
          width: layout.width - 8,
          height: metric.height - 2,
          rx: 6
        }));

        // 选中或当前 HEAD 的左侧强调细条
        group.append(element('rect', {
          class: 'commit-row-accent',
          x: 4 - point.x,
          y: metric.top - point.y + 4,
          width: 3,
          height: metric.height - 8,
          rx: 1.5
        }));

        // 当前 HEAD 外圈光环
        if (active) {
          group.append(element('circle', {
            class: 'head-ring',
            r: NODE_RADIUS + 3.5,
            fill: 'none',
            stroke: '#10b981',
            'stroke-width': 1.5,
            opacity: 0.45
          }));
        }

        // 提交圆点：合并提交使用 IDEA 风格白心彩圈，普通提交使用实心彩点
        group.append(element('circle', {
          class: 'commit-dot',
          r: NODE_RADIUS,
          fill: isMerge ? '#ffffff' : dotColor,
          stroke: isMerge ? dotColor : '#ffffff',
          'stroke-width': isMerge ? 2.5 : 2
        }));

        // 提交 ID 轻量徽章（C0 / C1 / C2）
        const idRelX = metric.infoX - point.x;
        group.append(element('rect', {
          class: 'commit-id-bg',
          x: idRelX,
          y: -9.5,
          width: ID_WIDTH,
          height: 19,
          rx: 4
        }));
        group.append(element('text', {
          class: 'commit-id-text',
          x: idRelX + ID_WIDTH / 2,
          y: 0.5,
          'text-anchor': 'middle',
          'dominant-baseline': 'central'
        }, commit.id));

        // 提交说明正文
        const msgRelX = metric.msgX - point.x;
        group.append(element('text', {
          class: 'commit-msg',
          x: msgRelX,
          y: 0.5,
          'dominant-baseline': 'central'
        }, metric.displayMsg));

        // 仅远程提交标注胶囊
        if (!local && metric.remoteBadgeX !== null) {
          const rx = metric.remoteBadgeX - point.x;
          group.append(element('rect', {
            class: 'remote-badge-bg',
            x: rx,
            y: -8.5,
            width: 44,
            height: 17,
            rx: 4
          }));
          group.append(element('text', {
            class: 'node-hash',
            x: rx + 22,
            y: 0.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central'
          }, '仅远程'));
        }

        const select = () => {
          this.selectedId = commit.id;
          svg.querySelectorAll('.node-selected').forEach(node => node.classList.remove('node-selected'));
          group.classList.add('node-selected');
          this.onSelect(commit, !local);
        };
        group.addEventListener('click', select);
        group.addEventListener('keydown', event => {
          if (['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            select();
          }
        });
        nodesLayer.append(group);
      });

      // 绘制分支 / 远程 / 标签胶囊
      const tagPositions = new Map();
      const prefersReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      for (const { ref, x, y, width, height } of layout.labels) {
        const previous = this.previousTags?.get(ref.key);
        const changed = options.animate && !prefersReduced &&
          (!previous || previous.id !== ref.id || previous.active !== ref.active || previous.x !== x || previous.y !== y);

        const group = element('g', {
          class: 'branch-tag tag-' + ref.kind + (ref.active ? ' is-active' : '') + (changed ? ' changed-ref' : ''),
          'data-ref': ref.key,
          transform: `translate(${x} ${y})`
        });

        const styles = {
          head: { fill: '#d1fae5', stroke: '#059669' },
          local: ref.active ? { fill: '#d1fae5', stroke: '#059669' } : { fill: '#e0f2fe', stroke: '#38bdf8' },
          tag: { fill: '#fef3c7', stroke: '#f59e0b' },
          tracking: { fill: '#f1f5f9', stroke: '#94a3b8' },
          remote: { fill: '#ede9fe', stroke: '#a78bfa' }
        }[ref.kind];

        group.append(element('rect', {
          width,
          height,
          rx: 5,
          fill: styles.fill,
          stroke: styles.stroke,
          'stroke-dasharray': ref.small ? '3 2' : 'none'
        }));

        if (ref.active) {
          const badgeText = ref.detached ? '分离状态' : 'HEAD';
          const badgeW = ref.detached ? 44 : 32;
          group.append(element('rect', {
            class: 'head-pill-bg',
            x: 2,
            y: 2,
            width: badgeW,
            height: height - 4,
            rx: 3.5,
            fill: '#059669'
          }));
          group.append(element('text', {
            class: 'head-caption',
            x: 2 + badgeW / 2,
            y: height / 2 + 0.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central'
          }, badgeText));
          group.append(element('text', {
            class: 'branch-label-text',
            x: badgeW + 4 + (width - badgeW - 6) / 2,
            y: height / 2 + 0.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central'
          }, ref.text));
        } else {
          group.append(element('text', {
            class: 'branch-label-text',
            x: width / 2,
            y: height / 2 + 0.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central'
          }, ref.text));
        }

        tagsLayer.append(group);
        tagPositions.set(ref.key, { x, y, id: ref.id, active: ref.active });
        if (changed) {
          group.animate([{ opacity: 0.35 }, { opacity: 1 }], {
            duration: options.animationDuration ?? 450,
            easing: options.animationDuration ? 'linear' : 'ease-out'
          });
        }
      }

      this.previous = positions;
      this.previousTags = tagPositions;
    }

    _applySize() {
      const stage = this.svg.parentElement;
      if (this.fitted) {
        stage?.classList?.add('is-fitted');
        this.svg.style.width = '100%';
        this.svg.style.height = '100%';
        return;
      }
      stage?.classList?.remove('is-fitted');
      if (this._viewBox) {
        this.svg.style.width = Math.round(this._viewBox.width * this.zoom) + 'px';
        this.svg.style.height = Math.round(this._viewBox.height * this.zoom) + 'px';
      } else {
        this.svg.style.width = this.zoom * 100 + '%';
        this.svg.style.height = this.zoom * 100 + '%';
      }
    }

    get canZoomIn() { return this.zoom < MAX_ZOOM; }
    get canZoomOut() { return this.zoom > MIN_ZOOM; }

    /** 调节纵向提交图显示比例；默认 100% 保持 1:1 清晰字号，可按需缩小总览或放大细节。 */
    setZoom(value) {
      this.fitted = false;
      this.zoom = Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value)) * 100) / 100;
      this._applySize();
    }

    /** 一键将整张提交图等比缩放到当前画布容器内完整可见。 */
    fit() {
      this.fitted = true;
      this.zoom = 1;
      this._applySize();
    }
  }

  CommitGraph.DEFAULT_ZOOM = DEFAULT_ZOOM;
  CommitGraph.MIN_ZOOM = MIN_ZOOM;
  CommitGraph.MAX_ZOOM = MAX_ZOOM;
  root.CommitGraph = CommitGraph;
})(globalThis);
