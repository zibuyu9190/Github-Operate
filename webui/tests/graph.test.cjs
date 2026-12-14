const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Simulator, SCENES } = require('../simulator.js');

/** 最小 DOM 仅用于观察真实绘图器输出与动画调用，不替代浏览器布局验证。 */
function renderer(reducedMotion) {
  const animations = [], animationOptions = [];
  class Element {
    constructor(tag) {
      this.tag = tag; this.attrs = {}; this.children = []; this.style = {}; this.events = {};
      this.classList = { add() {}, remove() {} };
    }
    setAttribute(name, value) { this.attrs[name] = value; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(name, handler) { this.events[name] = handler; }
    animate(frames, options) { animations.push(frames); animationOptions.push(options); }
    querySelectorAll() { return []; }
  }
  const context = vm.createContext({ document: { createElementNS: (_ns, tag) => new Element(tag) }, matchMedia: () => ({ matches: reducedMotion }) });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../graph.js'), 'utf8'), context);
  const svg = new Element('svg');
  svg.parentElement = { clientWidth: 480, clientHeight: 620, classList: { add() {}, remove() {} } };
  const selections = [], graph = new context.CommitGraph(svg, commit => selections.push(commit.id));
  const all = () => { const found = []; const scan = item => { found.push(item); item.children.forEach(scan); }; scan(svg); return found; };
  return { graph, svg, animations, animationOptions, selections, all, CommitGraph: context.CommitGraph };
}

test('纵向提交图布局保留分叉，新提交在上、边向下指向父提交，节点支持键盘选择', () => {
  const view = renderer(false), sim = new Simulator('branches'); view.graph.draw(sim.state);
  const layout = view.graph.layout(sim.state);
  assert.ok(layout.positions.get('C1').y < layout.positions.get('C0').y);
  assert.ok(layout.positions.get('C2').y < layout.positions.get('C1').y);
  assert.ok(layout.positions.get('C3').y < layout.positions.get('C1').y);
  assert.notEqual(layout.positions.get('C2').x, layout.positions.get('C3').x);
  const edges = view.all().filter(e => e.attrs.class === 'commit-edge');
  assert.equal(edges.length, 3);
  assert.ok(edges.every(e => e.attrs['marker-end'] === 'url(#parent-arrow)'));
  const node = view.all().find(e => e.attrs['aria-label']?.startsWith('C2 '));
  node.events.keydown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(view.selections, ['C2']);
});

test('基础历史自上而下展开，节点和标签文字保持正向，所有标签都在画布内', () => {
  const view = renderer(false), sim = new Simulator(); view.graph.draw(sim.state);
  const layout = view.graph.layout(sim.state), points = ['C2', 'C1', 'C0'].map(id => layout.positions.get(id));
  assert.ok(points[0].y < points[1].y && points[1].y < points[2].y);
  assert.ok(points.every(point => point.x === points[0].x));
  for (const tag of layout.labels) {
    assert.ok(tag.x >= 0 && tag.x + tag.width <= layout.width);
    assert.ok(tag.y >= 0 && tag.y + tag.height <= layout.height);
  }
  assert.ok(view.all().every(element => !/rotate|matrix/.test(element.attrs.transform || '')));
  assert.ok(view.all().some(element => element.textContent === 'origin/main'));
  assert.ok(view.all().some(element => element.textContent === 'HEAD'));
});

test('默认按 1:1 可读比例渲染，缩放范围与适应模式切换准确', () => {
  const view = renderer(false), sim = new Simulator('branches'); view.graph.draw(sim.state);
  const layout = view.graph.layout(sim.state);
  const size = () => [view.svg.style.width, view.svg.style.height];
  assert.equal(view.svg.attrs.preserveAspectRatio, 'xMidYMid meet');
  assert.deepEqual(size(), [Math.round(layout.viewBox.width) + 'px', Math.round(layout.viewBox.height) + 'px']);
  view.graph.setZoom(2.5);
  assert.equal(view.graph.zoom, view.CommitGraph.MAX_ZOOM);
  assert.equal(view.graph.canZoomIn, false);
  view.graph.setZoom(0.2);
  assert.equal(view.graph.zoom, view.CommitGraph.MIN_ZOOM);
  assert.equal(view.graph.canZoomOut, false);
  view.graph.fit();
  view.graph.draw(sim.state);
  assert.deepEqual(size(), ['100%', '100%']);
  assert.equal(view.graph.fitted, true);
  assert.equal(view.graph.canZoomOut, true);
});

for (const reduced of [false, true]) test('分支移动在减少动画偏好为 ' + reduced + ' 时遵循动画策略', () => {
  const view = renderer(reduced), sim = new Simulator('reset');
  for (const refs of [sim.state.branches, sim.state.tracking, sim.state.remote.branches, sim.state.upstreams]) delete refs.dev;
  view.graph.draw(sim.state);
  sim.execute('git reset --hard HEAD~1'); view.graph.draw(sim.state, { animate: true });
  assert.equal(view.animations.length > 0, !reduced);
  assert.ok(view.animations.every(frames => frames.every(frame => !Object.hasOwn(frame, 'transform'))));
  const orphan = view.all().find(e => e.attrs['aria-label']?.startsWith('C2 ')); assert.match(orphan.attrs.class, /orphan/);
});

test('手动重播可放慢分支指针提示，正常命令与减少动画偏好保持原行为', () => {
  for (const reduced of [false, true]) for (const duration of [undefined, 6000]) {
    const view = renderer(reduced), sim = new Simulator('reset'); view.graph.draw(sim.state);
    sim.execute('git reset --hard HEAD~1');
    view.graph.draw(sim.state, { animate: true, animationDuration: duration });
    assert.equal(view.animationOptions.length > 0, !reduced);
    assert.ok(view.animationOptions.every(options => options.duration === (duration ?? 450)));
    assert.ok(view.animationOptions.every(options => options.easing === (duration ? 'linear' : 'ease-out')));
  }
});

test('HEAD 在相同提交的分支间切换也持续提示变化，原样重绘不误报引用移动', () => {
  const sim = new Simulator(), view = renderer(false);
  view.graph.draw(sim.state);
  sim.execute('git switch dev'); view.graph.draw(sim.state, { animate: true, animationDuration: 6000 });
  const tags = view.all().filter(item => item.attrs['data-ref']?.startsWith('local:'));
  assert.equal(tags.length, 2); assert.ok(tags.every(item => item.attrs.class.includes('changed-ref')));
  const before = view.animations.length;
  view.graph.draw(sim.state, { animate: true, animationDuration: 6000 });
  assert.equal(view.animations.length, before);
  assert.ok(view.all().every(item => !item.attrs.class?.includes('changed-ref')));
});

test('fetch 前远程独有节点有区别标记，分支文本保持纯文本', () => {
  const view = renderer(false), sim = new Simulator(); sim.simulateRemote(); sim.execute('git branch "<img>"'); view.graph.draw(sim.state);
  assert.equal(view.all().filter(e => e.tag === 'img').length, 0);
  assert.ok(view.all().some(e => e.textContent === '<img>'));
  assert.ok(view.all().some(e => String(e.attrs.class).includes('remote-only')));
});

function run(sim, text) {
  const result = sim.execute(text); assert.equal(result.ok, true, text + ': ' + result.output); return result;
}

test('标签拥有独立引用标记并保护离开分支的提交，删除后恢复游离样式', () => {
  const sim = new Simulator(), view = renderer(false);
  sim.editFile('hello.txt', '标签版本\n'); run(sim, 'git add .'); run(sim, 'git commit -m "标签版本"');
  const id = sim.headId(); run(sim, 'git tag v1'); run(sim, 'git reset --hard HEAD~1'); view.graph.draw(sim.state);
  assert.ok(view.all().some(e => e.textContent === 'tag: v1'));
  assert.ok(!String(view.all().find(e => e.attrs['aria-label']?.startsWith(id + ' ')).attrs.class).includes('orphan'));
  run(sim, 'git tag -d v1'); view.graph.draw(sim.state);
  assert.match(view.all().find(e => e.attrs['aria-label']?.startsWith(id + ' ')).attrs.class, /orphan/);
});

function commitFile(sim, path, text) {
  sim.editFile(path, text); run(sim, 'git add ' + path); run(sim, 'git commit -m "布局练习"'); return sim.headId();
}

test('交替在两分支提交后合并：延续父提交竖直轨道，不因创建顺序左右交换', () => {
  const view = renderer(false), sim = new Simulator('conflict');
  const main = commitFile(sim, 'hello.txt', 'main分支\n');
  run(sim, 'git switch bugFix'); const feature = commitFile(sim, 'hello.txt', 'bugfix\n');
  run(sim, 'git switch main'); assert.equal(run(sim, 'git merge bugFix').conflict, true);
  const merge = commitFile(sim, 'hello.txt', 'main分支\nbugfix\n'), before = sim.snapshot();
  view.graph.draw(sim.state); const { positions } = view.graph.layout(sim.state);
  assert.equal(positions.get(main).x, positions.get('C3').x);
  assert.equal(positions.get(feature).x, positions.get('C2').x);
  assert.ok(positions.get(feature).x < positions.get(main).x);
  assert.equal(positions.get(merge).x, positions.get(main).x);
  assert.ok(positions.get(merge).y < positions.get(feature).y && positions.get(feature).y < positions.get(main).y);
  assert.equal(view.all().filter(e => e.attrs.class === 'commit-edge').length, 7);
  assert.deepEqual(sim.snapshot(), before);
});

test('分支长度不同或轮流追加提交时，已有提交链保持原轨道，切换 HEAD 不改变排列', () => {
  const view = renderer(false), sim = new Simulator('branches');
  const main = [commitFile(sim, 'main.txt', '1\n'), commitFile(sim, 'main.txt', '2\n'), commitFile(sim, 'main.txt', '3\n')];
  const before = view.graph.layout(sim.state).positions;
  run(sim, 'git switch bugFix'); const feature = [commitFile(sim, 'feature.txt', '1\n'), commitFile(sim, 'feature.txt', '2\n')];
  const layout = view.graph.layout(sim.state);
  for (const id of main) assert.equal(layout.positions.get(id).x, layout.positions.get('C3').x);
  for (const id of feature) assert.equal(layout.positions.get(id).x, layout.positions.get('C2').x);
  for (const [id, point] of before) assert.equal(layout.positions.get(id).x, point.x);
  run(sim, 'git switch main');
  assert.deepEqual(view.graph.layout(sim.state).positions, layout.positions);
});

test('一条分支再次分叉时避开已有轨道，多分支行不重叠且画布容纳全部标签', () => {
  const view = renderer(false), sim = new Simulator('branches');
  run(sim, 'git switch bugFix'); const fork = sim.headId();
  commitFile(sim, 'feature.txt', 'a\n');
  run(sim, 'git checkout ' + fork); run(sim, 'git switch -c extra');
  commitFile(sim, 'extra.txt', 'b\n');
  run(sim, 'git switch main'); commitFile(sim, 'main.txt', 'c\n');
  view.graph.draw(sim.state); const layout = view.graph.layout(sim.state);
  const ys = [...layout.positions.values()].map(point => point.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 36);
  for (const tag of view.all().filter(e => String(e.attrs.class).includes('branch-tag'))) {
    const x = Number(tag.attrs.transform.match(/translate\(([^ ]+)/)[1]);
    const rect = tag.children.find(e => e.tag === 'rect');
    assert.ok(x >= 0 && x + Number(rect.attrs.width) <= layout.width);
  }
});

test('九场景及变基、远程合并后：每条边向下指向真实父提交，重绘与 fetch 不改变已有轨道', () => {
  for (const scene of Object.keys(SCENES)) {
    const view = renderer(false), sim = new Simulator(scene);
    if (scene === 'branches') run(sim, 'git merge bugFix');
    if (scene === 'rebase') run(sim, 'git rebase main');
    if (scene === 'reset') run(sim, 'git reset --hard HEAD~1');
    if (scene === 'remote') { run(sim, 'git fetch'); run(sim, 'git pull --no-rebase'); run(sim, 'git push'); }
    const layout = view.graph.layout(sim.state), before = sim.snapshot();
    view.graph.draw(sim.state); view.graph.draw(sim.state);
    assert.deepEqual(view.graph.layout(sim.state).positions, layout.positions);
    assert.deepEqual(sim.snapshot(), before);
    const edges = view.all().filter(e => e.attrs.class === 'commit-edge'); let index = 0;
    const radius = Number(view.all().find(e => e.attrs.class === 'commit-dot').attrs.r);
    for (const commit of layout.commits) for (const parent of commit.parents) {
      const point = layout.positions.get(commit.id), to = layout.positions.get(parent);
      assert.ok(point.y < to.y, scene + ': child above parent');
      const values = edges[index++].attrs.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
      assert.ok(Math.abs(Math.hypot(values[0] - point.x, values[1] - point.y) - (radius + 1.5)) < .05);
      assert.ok(Math.abs(Math.hypot(values.at(-2) - to.x, values.at(-1) - to.y) - (radius + 4.5)) < .05);
      assert.ok(values[1] > point.y && values.at(-1) < to.y);
      assert.equal(edges[index - 1].attrs['marker-end'], 'url(#parent-arrow)');
    }
    assert.equal(edges.length, index);
  }
  const view = renderer(false), sim = new Simulator('remote'), before = view.graph.layout(sim.state).positions;
  run(sim, 'git fetch');
  for (const [id, point] of before) assert.equal(view.graph.layout(sim.state).positions.get(id).x, point.x);
});

/** 从实际 SVG 路径取样并检测线段穿框，独立于布局器的轨道计算。 */
function pathSegments(d, offset = [0, 0]) {
  const tokens = d.match(/[MLCQ]|-?\d+(?:\.\d+)?/g), segments = []; let point;
  while (tokens.length) {
    const command = tokens.shift(), count = { M: 2, L: 2, Q: 4, C: 6 }[command];
    assert.ok(count, '未知 SVG 路径指令：' + command);
    const values = tokens.splice(0, count).map(Number), controls = [];
    for (let i = 0; i < count; i += 2) controls.push([values[i] + offset[0], values[i + 1] + offset[1]]);
    if (command === 'M') { point = controls[0]; continue; }
    const curve = [point, ...controls];
    for (let step = 1; step <= 128; step++) {
      const t = step / 128; let points = curve;
      while (points.length > 1) points = points.slice(1).map((p, i) => p.map((v, axis) => points[i][axis] * (1 - t) + v * t));
      segments.push([point, points[0]]); point = points[0];
    }
  }
  return segments;
}

function crossesBox([a, b], box) {
  let enter = 0, leave = 1;
  for (let axis = 0; axis < 2; axis++) {
    const delta = b[axis] - a[axis], low = (axis ? box.y : box.x) - 2;
    const high = (axis ? box.y + box.height : box.x + box.width) + 2;
    if (!delta) { if (a[axis] < low || a[axis] > high) return false; }
    else {
      const ends = [(low - a[axis]) / delta, (high - a[axis]) / delta].sort((x, y) => x - y);
      enter = Math.max(enter, ends[0]); leave = Math.min(leave, ends[1]);
      if (enter > leave) return false;
    }
  }
  return true;
}

function assertLabelsClear(view, state) {
  const before = JSON.stringify(state); view.graph.draw(state);
  const layout = view.graph.layout(state);
  const tags = view.all().filter(e => String(e.attrs.class).includes('branch-tag')).map(tag => {
    const [x, y] = tag.attrs.transform.match(/-?\d+(?:\.\d+)?/g).map(Number);
    const rect = tag.children.find(e => e.tag === 'rect');
    return { key: tag.attrs['data-ref'], x, y, width: Number(rect.attrs.width), height: Number(rect.attrs.height) };
  });
  const lines = view.all().filter(e => e.attrs.class === 'commit-edge').map(e => ({ key: '提交连线', segments: pathSegments(e.attrs.d) }));
  for (const line of lines) for (const tag of tags) {
    assert.equal(line.segments.some(segment => crossesBox(segment, tag)), false, line.key + ' 不应穿过 ' + tag.key);
  }
  for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
    const a = tags[i], b = tags[j];
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, a.key + ' 与 ' + b.key + ' 不应重叠');
  }
  for (const tag of tags) {
    assert.ok(tag.x >= 0 && tag.x + tag.width <= layout.width, tag.key + ' 应在画布宽度内');
    assert.ok(tag.y >= 0 && tag.y + tag.height <= layout.height, tag.key + ' 应在画布高度内');
  }
  assert.equal(JSON.stringify(state), before);
}

test('根提交挂 origin/main 且分为三支：所有标签折行防撞且与轨线彻底分离', () => {
  const view = renderer(false), sim = new Simulator('basic');
  run(sim, 'git reset --hard C0');
  sim.state.tracking.main = 'C0'; sim.state.remote.branches.main = 'C0';
  sim.state.branches.dev = 'C0'; sim.state.tracking.dev = 'C0'; sim.state.remote.branches.dev = 'C0';
  run(sim, 'git switch dev'); commitFile(sim, 'dev.txt', 'dev\n');
  run(sim, 'git switch main'); run(sim, 'git switch -c test01'); commitFile(sim, 'test.txt', 'test\n');
  run(sim, 'git switch main'); commitFile(sim, 'main.txt', 'main\n');
  assertLabelsClear(view, sim.state);
  assert.equal(sim.state.tracking.main, 'C0');
  for (let i = 0; i < 7; i++) run(sim, 'git branch feature-with-a-long-branch-name-' + i);
  assertLabelsClear(view, sim.state);
  sim.simulateRemote(); assertLabelsClear(view, sim.state);
  run(sim, 'git fetch'); assertLabelsClear(view, sim.state);
});

test('九类场景和跨层合并：长名称、多层标签及 HEAD 说明均不被连线穿过', () => {
  const view = renderer(false);
  for (const scene of Object.keys(SCENES)) assertLabelsClear(view, new Simulator(scene).state);
  const sim = new Simulator('basic');
  for (let i = 0; i < 4; i++) commitFile(sim, 'main.txt', String(i));
  run(sim, 'git switch dev'); commitFile(sim, 'dev.txt', 'dev');
  run(sim, 'git branch very-long-branch-name-for-label-clearance');
  run(sim, 'git switch main'); run(sim, 'git merge dev');
  assertLabelsClear(view, sim.state);
});

function unevenMerge(longOnLeft) {
  const sim = new Simulator('basic');
  run(sim, longOnLeft ? 'git switch dev' : 'git switch -c topic');
  commitFile(sim, longOnLeft ? 'dev.txt' : 'topic.txt', '1\n');
  run(sim, 'git switch main'); run(sim, longOnLeft ? 'git switch -c topic' : 'git switch dev');
  commitFile(sim, longOnLeft ? 'topic.txt' : 'dev.txt', '1\n');
  if (longOnLeft) run(sim, 'git switch dev');
  commitFile(sim, 'dev.txt', '2\n'); run(sim, 'git push -u origin dev');
  run(sim, 'git merge topic'); run(sim, 'git branch -d topic');
  return sim;
}

function sampledLength(segments) { return segments.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0); }

function segmentsMeet([a, b], [c, d]) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const epsilon = .00001;
  if (Math.max(a[0], b[0]) + epsilon < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) + epsilon < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) + epsilon < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) + epsilon < Math.min(a[1], b[1])) return false;
  return cross(a, b, c) * cross(a, b, d) <= epsilon && cross(c, d, a) * cross(c, d, b) <= epsilon;
}

/** 校验真实父关系完整性、零节点穿透和零标签重叠；allowCross=false 时同时要求连线零交叉。 */
function assertRoutesClear(view, state, allowCross = false) {
  assertLabelsClear(view, state);
  const layout = view.graph.layout(state);
  assert.deepEqual(Array.from(layout.edges, edge => edge.commit + '→' + edge.parent),
    Array.from(layout.commits).flatMap(commit => Array.from(commit.parents, parent => commit.id + '→' + parent)), '每条真实父关系都必须绘制');
  assert.deepEqual(view.all().filter(e => e.attrs.class === 'commit-edge').map(e => e.attrs.d), Array.from(layout.edges, edge => edge.path));
  const radius = Number(view.all().find(e => e.attrs.class === 'commit-dot').attrs.r);
  const routes = layout.edges.map(edge => ({ edge, key: edge.commit + '→' + edge.parent, segments: pathSegments(edge.path) }));
  // 任何边都不能穿过其他提交圆点
  for (const route of routes) {
    for (const [id, point] of layout.positions) {
      if (id === route.edge.commit || id === route.edge.parent) continue;
      assert.equal(route.segments.some(segment => crossesBox(segment, { x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2 })), false, route.key + ' 不应穿过节点 ' + id);
    }
  }
  if (!allowCross) {
    for (let i = 0; i < routes.length; i++) for (const other of routes.slice(i + 1)) {
      assert.ok(!routes[i].segments.some(a => other.segments.some(b => segmentsMeet(a, b))), routes[i].key + ' 与 ' + other.key + ' 不应交叉或贴合');
    }
  }
  return layout;
}

for (const count of [1, 2, 3, 5, 8]) test('可快进历史使用 --no-ff 后主线与功能线分开，推送前后均无交叉：提交数=' + count, () => {
  const sim = new Simulator(), view = renderer(true);
  run(sim, 'git switch dev'); run(sim, 'git push -u origin dev');
  const feature = [];
  for (let i = 0; i < count; i++) feature.push(commitFile(sim, 'dev.txt', String(i)));
  run(sim, 'git push'); run(sim, 'git switch main'); run(sim, 'git merge --no-ff origin/dev');
  const merge = sim.headId(), before = sim.snapshot();
  for (const pushed of [false, true]) {
    if (pushed) run(sim, 'git push');
    const snapshot = sim.snapshot(), layout = assertRoutesClear(view, sim.state);
    assert.equal(layout.positions.get(merge).x, layout.positions.get('C2').x, '合并提交应回到主线轨道');
    for (const id of feature) assert.equal(layout.positions.get(id).x, layout.positions.get(feature[0]).x);
    assert.notEqual(layout.positions.get(feature[0]).x, layout.positions.get(merge).x, '功能提交应占用独立侧轨');
    assert.deepEqual(Array.from(layout.objects[merge].parents), ['C2', feature.at(-1)]);
    assert.deepEqual(view.graph.layout(sim.state).edges, layout.edges);
    assert.deepEqual(sim.snapshot(), snapshot);
  }
  assert.deepEqual(sim.state.commits, before.commits);
});

test('连续与嵌套的 --no-ff 合并复用主线且内层功能线独立，删除引用和切换 HEAD 不改变轨道', () => {
  const sim = new Simulator(), view = renderer(true);
  run(sim, 'git switch dev');
  commitFile(sim, 'dev.txt', '1');
  run(sim, 'git switch -c feature');
  commitFile(sim, 'feature.txt', '1'); commitFile(sim, 'feature.txt', '2');
  run(sim, 'git switch dev'); run(sim, 'git merge --no-ff feature');
  run(sim, 'git switch main'); run(sim, 'git merge --no-ff dev');
  const firstMerge = sim.headId();
  run(sim, 'git switch dev'); run(sim, 'git merge main');
  commitFile(sim, 'dev.txt', '2');
  run(sim, 'git switch main'); run(sim, 'git merge --no-ff dev');
  const layout = assertRoutesClear(view, sim.state);
  assert.equal(layout.positions.get(sim.headId()).x, layout.positions.get(firstMerge).x);
  run(sim, 'git push origin dev'); run(sim, 'git branch -d feature'); run(sim, 'git branch -d dev');
  for (const [id, point] of layout.positions) assert.equal(view.graph.layout(sim.state).positions.get(id).x, point.x);
  assertRoutesClear(view, sim.state);
  run(sim, 'git switch --detach HEAD');
  for (const [id, point] of layout.positions) assert.equal(view.graph.layout(sim.state).positions.get(id).x, point.x);
  assertRoutesClear(view, sim.state);
});

test('功能分支在强制合并后继续提交仍沿用侧轨，带长标签再次合并时零碰撞', () => {
  const sim = new Simulator(), view = renderer(true);
  run(sim, 'git switch dev');
  const first = commitFile(sim, 'dev.txt', '1');
  run(sim, 'git switch main'); run(sim, 'git merge --no-ff dev');
  run(sim, 'git switch dev');
  const next = commitFile(sim, 'dev.txt', '2');
  run(sim, 'git switch main'); run(sim, 'git merge --no-ff dev');
  for (let i = 0; i < 5; i++) run(sim, 'git branch feature-with-a-long-name-' + i);
  const layout = assertRoutesClear(view, sim.state);
  assert.equal(layout.positions.get(first).x, layout.positions.get(next).x);
});

test('功能分支先同步集成线再使用 --no-ff 汇入：保留真实父关系，不穿节点也不撞标签', () => {
  const sim = new Simulator(), view = renderer(true);
  run(sim, 'git switch -c order');
  commitFile(sim, 'order.txt', '1'); commitFile(sim, 'order.txt', '2');
  run(sim, 'git switch main'); run(sim, 'git merge --no-ff order');
  run(sim, 'git switch --detach C2'); run(sim, 'git switch -c cart');
  commitFile(sim, 'cart.txt', '1'); run(sim, 'git merge main');
  run(sim, 'git switch main'); run(sim, 'git merge --no-ff cart');
  assertRoutesClear(view, sim.state, true);
});

for (const branch of ['main', 'bugFix']) test('已有分叉的 ' + branch + ' 分支再强制合并功能线时不穿节点也不挤占另一分支', () => {
  const sim = new Simulator('branches'), view = renderer(true);
  run(sim, 'git switch ' + branch); run(sim, 'git switch -c feature');
  commitFile(sim, 'feature.txt', '1'); commitFile(sim, 'feature.txt', '2');
  run(sim, 'git switch ' + branch); run(sim, 'git merge --no-ff feature');
  assertRoutesClear(view, sim.state, branch === 'bugFix');
});

for (const left of [false, true]) test('不等长分支合并与镜像：连线紧凑，无交叉或节点穿透，左侧长链=' + left, () => {
  const sim = unevenMerge(left), view = renderer(false), before = sim.snapshot();
  const layout = view.graph.layout(sim.state), merge = layout.objects[sim.headId()];
  const route = layout.edges.find(edge => edge.commit === merge.id && edge.parent === merge.parents[1]);
  const segments = pathSegments(route.path), child = layout.positions.get(merge.id), parent = layout.positions.get(merge.parents[1]);
  const xMin = Math.min(child.x, parent.x) - 12, xMax = Math.max(child.x, parent.x) + 12;
  assert.ok(segments.every(segment => segment.every(([x]) => x >= xMin && x <= xMax)), '跨行线应留在两个轨道之间');
  assert.ok(sampledLength(segments) < Math.abs(parent.y - child.y) + Math.abs(child.x - parent.x) + 40);
  assertRoutesClear(view, sim.state);
  assert.deepEqual(sim.snapshot(), before);
});

test('同一父提交的多条入线和合并提交的出线分别连接独立圆周入口', () => {
  const view = renderer(false), sim = unevenMerge(false), layout = view.graph.layout(sim.state);
  for (const [field, end] of [['parent', true], ['commit', false]]) {
    const groups = new Map();
    for (const edge of layout.edges) {
      const segments = pathSegments(edge.path), point = end ? segments.at(-1)[1] : segments[0][0];
      if (!groups.has(edge[field])) groups.set(edge[field], []); groups.get(edge[field]).push(point);
    }
    for (const points of groups.values()) for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      assert.ok(Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]) >= 6.5);
    }
  }
});

test('跨层合并绕开中间节点、长分支标签和 HEAD 说明，重复绘制路径稳定', () => {
  const sim = new Simulator('basic'), view = renderer(false);
  run(sim, 'git branch topic');
  for (let i = 0; i < 5; i++) commitFile(sim, 'main.txt', String(i));
  run(sim, 'git switch topic'); commitFile(sim, 'topic.txt', 'topic');
  for (let i = 0; i < 5; i++) run(sim, 'git branch long-feature-label-for-routing-' + i);
  run(sim, 'git switch main'); run(sim, 'git merge topic');
  const layout = assertRoutesClear(view, sim.state);
  assert.deepEqual(view.graph.layout(sim.state).edges, layout.edges);
});
