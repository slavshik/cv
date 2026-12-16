/*
 * Nine Blocks: standalone web demo.
 * The rules come from src/coregame/model (BlocksField, BlockShape, GameModel) and the look
 * from src/coregame/view. It is rewritten for a plain 2D canvas so it runs without the
 * private @dp-instant framework, pixi or a build step.
 */

// ---------------------------------------------------------------- constants
const W = 560;
const H = 1000;
const N = 9;
const SIZE = 54; // CellSprite.SIZE
const SPACE = 1; // FieldView.SPACE
const FULL = SIZE + SPACE; // FieldView.BITSIZE_FULL
const FIELD_W = N * FULL - SPACE;
const FX = (W - FIELD_W) / 2;
const FY = 205;
const TRAY_SCALE = 0.75;
const TRAY_Y = FY + FIELD_W + 14;
const TRAY_H = 180;
const SLOT_W = (SIZE * 9) / 3;
const SLOT_X0 = (W - SIZE * 9) / 2;
const PU_Y = 138;
const BIN_X = W / 2;
const BIN_BOTTOM = H - 18;
const BIN_SCALE = 0.45;
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const LS = "nine_blocks_";

const STYLE = {bg1: "#424c79", bg2: "#32385a", screen: "#1e2038", explode: "#f5cb5c"};
const COLORS = [
    {front: "#f555bb", bg: "#d42e98"},
    {front: "#ffa338", bg: "#e47a00"},
    {front: "#1d9ffe", bg: "#0067b2"},
    {front: "#fde23d", bg: "#c7a400"},
    {front: "#00cf48", bg: "#019233"},
    {front: "#a954f3", bg: "#812eca"},
    {front: "#db4850", bg: "#c02b33"},
    {front: "#17d5b9", bg: "#00927c"}
];
const FIELD_DEBRIS = {front: STYLE.bg1, bg: STYLE.bg2};

const TEMPLATES = {
    DOT: [[1]],
    DDOT: [[1, 1]],
    CORNER: [[1, 1], [0, 1]],
    DIAGONAL_SHORT: [[1, 0], [0, 1]],
    SQUARE: [[1, 1], [1, 1]],
    L: [[1, 0], [1, 0], [1, 1]],
    T: [[1, 1, 1], [0, 1, 0]],
    Z: [[1, 1, 0], [0, 1, 1]],
    STRAIGHT: [[1, 1, 1, 1]]
};
const SHAPE_POOL = ["DDOT", "CORNER", "DIAGONAL_SHORT", "Z", "T", "L", "SQUARE", "STRAIGHT"];

// ---------------------------------------------------------------- helpers
const rnd = Math.random;
const pick = list => list[Math.floor(rnd() * list.length)];
const chance = p => rnd() < p;
const sign = () => (rnd() < 0.5 ? -1 : 1);
const wait = sec => new Promise(r => setTimeout(r, sec * 1000));
const key = p => p.x * N + p.y;

const E = {
    linear: t => t,
    quadOut: t => 1 - (1 - t) * (1 - t),
    sineIn: t => 1 - Math.cos((t * Math.PI) / 2),
    sineOut: t => Math.sin((t * Math.PI) / 2),
    backOut: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
    backIn: t => 2.70158 * t * t * t - 1.70158 * t * t,
    elasticOut:
        (p = 0.3) =>
        t =>
            t === 0 || t === 1
                ? t
                : Math.pow(2, -10 * t) * Math.sin(((t - p / 4) * 2 * Math.PI) / p) + 1
};

// ---------------------------------------------------------------- tweens
const tweens = [];
function tween(obj, to, o = {}) {
    const t = {obj, to, o, d: o.d ?? 0.3, delay: o.delay || 0, ease: o.ease || E.quadOut, el: 0};
    t.done = new Promise(r => (t.resolve = r));
    tweens.push(t);
    return t.done;
}
function kill(obj) {
    for (const t of tweens) {
        if (t.obj === obj && !t.dead) {
            t.dead = true;
            t.resolve();
        }
    }
}
function stepTweens(dt) {
    for (let i = 0; i < tweens.length; i++) {
        const t = tweens[i];
        if (t.dead) continue;
        t.el += dt;
        if (t.el < t.delay) continue;
        if (!t.from) {
            if (t.o.from) Object.assign(t.obj, t.o.from);
            t.from = {};
            for (const k in t.to) t.from[k] = t.obj[k];
            t.o.onStart?.();
        }
        const p = t.d > 0 ? Math.min(1, (t.el - t.delay) / t.d) : 1;
        const e = t.ease(p);
        for (const k in t.to) t.obj[k] = t.from[k] + (t.to[k] - t.from[k]) * e;
        if (p >= 1) {
            t.dead = true;
            t.o.onComplete?.();
            t.resolve();
        }
    }
    let j = 0;
    for (const t of tweens) if (!t.dead) tweens[j++] = t;
    tweens.length = j;
}

// ---------------------------------------------------------------- audio
const SPRITE = {
    bin_disposes_shape: [0, 1138],
    bin_open: [6000, 1232],
    bomb_click: [9000, 125],
    bomb_explosion: [11000, 2644],
    bonus_appeared: [15000, 1496],
    bonus_collected: [18000, 1826],
    combo_1: [21000, 2116],
    combo_2: [25000, 2067],
    combo_3: [29000, 2094],
    end_game: [33000, 6149],
    light_hint_shaking: [44000, 2768],
    light_tick: [48000, 188],
    magic_sqare: [50000, 961],
    no_moves_shaking: [52000, 1537],
    shape_breaks_1: [59000, 1805],
    shape_breaks_2: [62000, 1592],
    shape_breaks_3: [65000, 2028],
    shape_fly_back: [69000, 220],
    shape_place: [71000, 250],
    shuffle_shapes: [77000, 815]
};

const audio = (() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = AC ? new AC() : null;
    const master = ctx?.createGain();
    master?.connect(ctx.destination);
    const music = new Audio("assets/music/relax.mp3");
    music.loop = true;
    music.volume = 0.35;
    let buffer = null;
    let muted = localStorage.getItem(LS + "muted") === "1";
    let shake = null;
    let tickTS = 0;

    if (ctx) {
        fetch("assets/sounds/track.mp3")
            .then(r => r.arrayBuffer())
            .then(ab => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)))
            .then(b => (buffer = b))
            .catch(() => {});
    }
    const apply = () => {
        if (master) master.gain.value = muted ? 0 : 1;
        music.muted = muted;
    };
    apply();

    function play(name, loop = false) {
        if (!buffer || muted || ctx.state !== "running") return null;
        const [off, dur] = SPRITE[name];
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buffer;
        src.connect(gain).connect(master);
        if (loop) {
            src.loop = true;
            src.loopStart = off / 1000;
            src.loopEnd = (off + dur) / 1000;
            src.start(0, off / 1000);
        } else {
            src.start(0, off / 1000, dur / 1000);
        }
        return {src, gain};
    }
    return {
        play,
        get muted() {
            return muted;
        },
        toggle() {
            muted = !muted;
            localStorage.setItem(LS + "muted", muted ? "1" : "0");
            apply();
            if (!muted) this.unlock();
            return muted;
        },
        unlock() {
            ctx?.resume();
            if (!muted && music.paused) music.play().catch(() => {});
        },
        suspend() {
            ctx?.suspend();
            music.pause();
        },
        tick() {
            const now = performance.now();
            if (now - tickTS < 50) return;
            tickTS = now;
            this.stopShake();
            play("light_tick");
        },
        startShake() {
            if (shake) return;
            shake = play("light_hint_shaking", true);
            if (shake) {
                const g = shake.gain.gain;
                g.setValueAtTime(0, ctx.currentTime);
                g.linearRampToValueAtTime(1, ctx.currentTime + 0.5);
            }
        },
        stopShake() {
            if (!shake) return;
            const {src, gain} = shake;
            shake = null;
            gain.gain.cancelScheduledValues(ctx.currentTime);
            gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
            gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
            src.stop(ctx.currentTime + 0.35);
        }
    };
})();

// ---------------------------------------------------------------- model: shapes & field
const rotateCW = m => m[0].map((_, i) => m.map(r => r[i]).reverse());

class BlockShape {
    constructor(bits, position = {x: 0, y: 0}) {
        this.bits = bits.map(r => r.slice());
        this.position = position;
        this.color = pick(COLORS);
    }
}

class BlocksField {
    constructor() {
        this.bits = Array.from({length: N}, () => new Array(N).fill(0));
    }
    inside(p) {
        return p.x >= 0 && p.y >= 0 && p.x < N && p.y < N;
    }
    reset() {
        for (const col of this.bits) col.fill(0);
    }
    canPlace(shape, at) {
        const {bits} = shape;
        for (let i = 0; i < bits.length; i++) {
            for (let j = 0; j < bits[i].length; j++) {
                const p = {x: at.x + i, y: at.y + j};
                if (!this.inside(p)) return false;
                if (bits[i][j] && this.bits[p.x][p.y] !== 0) return false;
            }
        }
        return true;
    }
    positionsFor(shape) {
        const out = [];
        for (let x = 0; x < N; x++)
            for (let y = 0; y < N; y++) if (this.canPlace(shape, {x, y})) out.push({x, y});
        return out;
    }
    placeFor(shape) {
        for (let x = 0; x < N; x++)
            for (let y = 0; y < N; y++) if (this.canPlace(shape, {x, y})) return {x, y};
    }
    shapeCells(shape) {
        if (!this.canPlace(shape, shape.position)) return;
        const out = [];
        shape.bits.forEach((col, i) =>
            col.forEach((bit, j) => bit && out.push({x: shape.position.x + i, y: shape.position.y + j}))
        );
        return out;
    }
    dropInfo(positions) {
        const grid = this.bits.map(col => col.slice());
        const rows = new Set();
        const cols = new Set();
        positions.forEach(p => {
            grid[p.x][p.y] = 1;
            rows.add(p.y);
            cols.add(p.x);
        });
        const erased = new Map();
        let lines = 0;
        let squares = 0;
        rows.forEach(y => {
            if (grid.every(col => col[y])) {
                lines++;
                for (let x = 0; x < N; x++) erased.set(key({x, y}), {x, y});
            }
        });
        cols.forEach(x => {
            if (grid[x].every(Boolean)) {
                lines++;
                for (let y = 0; y < N; y++) erased.set(key({x, y}), {x, y});
            }
        });
        // a 3×3 square is checked when the drop touches it (BlocksField.get9BlockMatches)
        const blocks = new Set(positions.map(p => Math.floor(p.x / 3) * 3 + Math.floor(p.y / 3)));
        blocks.forEach(b => {
            const bx = Math.floor(b / 3) * 3;
            const by = (b % 3) * 3;
            let full = true;
            for (let x = bx; x < bx + 3; x++) for (let y = by; y < by + 3; y++) full &&= !!grid[x][y];
            if (full) {
                squares++;
                for (let x = bx; x < bx + 3; x++)
                    for (let y = by; y < by + 3; y++) erased.set(key({x, y}), {x, y});
            }
        });
        const erasedList = [...erased.values()];
        const remaining = positions.filter(p => !erased.has(key(p)));
        return {erased: erasedList, remaining, lines, squares, bounds: null};
    }
    shapeDropInfo(shape) {
        const cells = this.shapeCells(shape);
        if (!cells) return;
        const info = this.dropInfo(cells);
        info.shape = shape;
        return info;
    }
    drop(shape) {
        const info = this.shapeDropInfo(shape);
        if (!info) return;
        const b = {minx: Infinity, miny: Infinity, maxx: 0, maxy: 0};
        const grow = p => {
            b.minx = Math.min(b.minx, p.x);
            b.miny = Math.min(b.miny, p.y);
            b.maxx = Math.max(b.maxx, p.x);
            b.maxy = Math.max(b.maxy, p.y);
        };
        info.erased.forEach(p => {
            this.bits[p.x][p.y] = 0;
            grow(p);
        });
        info.remaining.forEach(p => {
            this.bits[p.x][p.y] = 1;
            if (!info.erased.length) grow(p);
        });
        info.bounds = b;
        return info;
    }
    bombPositions(pos, power = 3) {
        const out = [];
        const from = Math.floor(power / 2);
        const to = Math.ceil(power / 2);
        for (let x = pos.x - from; x < pos.x + to; x++)
            for (let y = pos.y - from; y < pos.y + to; y++) if (this.inside({x, y})) out.push({x, y});
        return out;
    }
    bomb(pos) {
        if (!this.inside(pos)) return;
        const erased = this.bombPositions(pos);
        erased.forEach(p => (this.bits[p.x][p.y] = 0));
        return {
            bounds: {minx: pos.x - 1, miny: pos.y - 1, maxx: pos.x + 1, maxy: pos.y + 1},
            erased,
            remaining: [],
            squares: 0,
            lines: 0,
            bomb: true
        };
    }
    positionsWithMask(mask) {
        const out = [];
        for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (this.bits[x][y] === mask) out.push({x, y});
        return out;
    }
}

// ---------------------------------------------------------------- state
const field = new BlocksField();
const G = {
    playing: false,
    over: false,
    busy: false,
    score: 0,
    shownScore: 0,
    best: +localStorage.getItem(LS + "best") || 0,
    bestBeaten: false,
    matches: 0,
    inRow: 0,
    moves: 0,
    removeCount: 1,
    shapes: [],
    available: []
};
const PU = (() => {
    let saved = {};
    try {
        saved = JSON.parse(localStorage.getItem(LS + "powerups") || "{}");
    } catch (e) {}
    const num = v => (Number.isFinite(v) ? v : 3);
    return {dot: num(saved.dot), bomb: num(saved.bomb), shuffle: num(saved.shuffle), selected: null};
})();
const savePU = () =>
    localStorage.setItem(LS + "powerups", JSON.stringify({dot: PU.dot, bomb: PU.bomb, shuffle: PU.shuffle}));

// view state
const cells = Array.from({length: N}, () => new Array(N).fill(null));
const bonuses = Array.from({length: N}, () => new Array(N).fill(null));
const fieldT = {px: FIELD_W / 2, py: FIELD_W / 2, dx: 0, dy: 0, rot: 0, alpha: 1};
const bin = {lift: 0, scale: BIN_SCALE, cap: 0, alpha: 1, open: false, dy: 0};
const debris = [];
const popups = [];
const flyers = [];
const confetti = [];
let trayViews = [];
let contour = null;
let bombMark = null;
let drag = null;
let time = 0;

const buttons = [
    {type: "dot", icon: "powerup-ico-block", x: W / 2 - 100},
    {type: "bomb", icon: "powerup-ico-bomb", x: W / 2},
    {type: "shuffle", icon: "powerup-ico-replace", x: W / 2 + 100}
].map(b => ({...b, y: PU_Y, scale: 1, badge: 1, dx: 0}));
const buttonOf = type => buttons.find(b => b.type === type);

// ---------------------------------------------------------------- model: game flow (GameModel)
function randomShape() {
    const shape = new BlockShape(TEMPLATES[pick(SHAPE_POOL)]);
    const turns = Math.floor(rnd() * 4);
    for (let i = 0; i < turns; i++) shape.bits = rotateCW(shape.bits);
    return shape;
}

function generateShapes() {
    for (let attempt = 0; attempt < 9; attempt++) {
        G.shapes = [0, 1, 2].map(randomShape);
        if (G.shapes.some(s => field.placeFor(s))) return;
    }
}

function updateAvailable() {
    G.available = G.shapes.filter(s => field.placeFor(s));
    if (G.available.length === 1) {
        const spots = field.positionsFor(G.available[0]);
        if (spots.length === 1) showContour(G.available[0].bits, spots[0], true);
    }
}

function updateShapes() {
    if (!G.shapes.length) generateShapes();
    updateAvailable();
    trayRefill();
}

function checkGameOver() {
    if (!G.available.length && !G.over) gameOver();
}

function proceedDropInfo(info) {
    if (!info) return false;
    const hasMatch = info.erased.length > 0 || info.bomb;
    if (hasMatch) {
        G.matches++;
        G.inRow++;
    } else {
        G.inRow = 0;
    }
    if ((hasMatch && G.matches % 3 === 0) || G.inRow > 1) {
        if (chance(0.05)) randomBonus(null, pick(["bomb", "dot"]));
    }
    info.matchesInRow = G.inRow;
    const multiplier = (info.bomb ? 2 : 1) + (info.squares + info.lines) * (G.inRow || 1);
    info.score = multiplier * (info.erased.length + info.remaining.length);
    addScore(info.score);
    onShapeDrop(info);

    const idx = G.shapes.indexOf(info.shape);
    if (idx !== -1) {
        G.shapes.splice(idx, 1);
        G.moves++;
    }
    if (G.moves % 10 === 0) G.removeCount = 1;
    updateBin();
    updateShapes();
    checkGameOver();
    return true;
}

function addScore(value) {
    G.score += value;
    if (!G.bestBeaten && G.best > 0 && G.score > G.best) {
        G.bestBeaten = true;
        burstConfetti();
    }
}

function randomBonus(at, type) {
    const pos = at || pick(field.positionsWithMask(1));
    if (!pos) return false;
    type = type || pick(["bomb", "shuffle", "dot"]);
    field.bits[pos.x][pos.y] = type;
    const b = {type, scale: 0};
    bonuses[pos.x][pos.y] = b;
    tween(b, {scale: 1}, {d: 0.4, ease: E.backOut});
    audio.play("bonus_appeared");
    return true;
}

function removeShape(shape) {
    const idx = G.shapes.indexOf(shape);
    if (idx === -1) return false;
    G.shapes.splice(idx, 1);
    G.removeCount = Math.max(0, G.removeCount - 1);
    trayViews = trayViews.filter(v => v.shape !== shape);
    updateBin();
    updateShapes();
    checkGameOver();
    return true;
}

function shapeForRemoval() {
    if (G.available.length < G.shapes.length) {
        const blocked = G.shapes.find(s => !G.available.includes(s));
        if (blocked) return blocked;
    }
    if (G.shapes.length > 1 && G.available.length === 1) return G.available[0];
    if (G.shapes.length === 1) return G.shapes[0];
}

function renewShapes() {
    generateShapes();
    updateAvailable();
    trayRefill();
    checkGameOver();
}

function putShape(shape) {
    return proceedDropInfo(field.drop(shape));
}

function dotAt(pos) {
    const shape = new BlockShape(TEMPLATES.DOT, pos);
    const info = field.drop(shape);
    PU.selected = null;
    if (!proceedDropInfo(info)) return false;
    PU.dot--;
    savePU();
    audio.play("magic_sqare");
    if (!info.erased.length && chance(0.5)) randomBonus(shape.position);
    return true;
}

async function bombAt(pos) {
    PU.selected = null;
    if (!field.inside(pos)) return;
    G.busy = true;
    PU.bomb--;
    savePU();
    bombMark = pos;
    setShaking(field.bombPositions(pos).map(p => cells[p.x][p.y]).filter(Boolean));
    audio.play("bomb_explosion");
    const icon = {
        img: "bomb",
        x: FX + pos.x * FULL + SIZE / 2,
        y: FY + pos.y * FULL + SIZE / 2,
        size: 90,
        scale: 1.5,
        alpha: 1
    };
    flyers.push(icon);
    await tween(icon, {scale: 1}, {d: 0.45, ease: E.elasticOut(0.3)});
    flyers.splice(flyers.indexOf(icon), 1);
    bombMark = null;
    proceedDropInfo(field.bomb(pos));
    G.busy = false;
}

// ---------------------------------------------------------------- view: field
function newCell(p, color) {
    return {x: p.x * FULL, y: p.y * FULL, color, scale: 1, rot: 0, alpha: 1, shaking: false};
}

let shakingCells = [];
function setShaking(list) {
    for (const c of shakingCells) {
        if (!list.includes(c) && c.shaking) {
            c.shaking = false;
            kill(c);
            tween(c, {scale: 1, rot: 0}, {d: 0.25, ease: E.sineOut});
        }
    }
    for (const c of list) {
        if (!c.shaking) {
            c.shaking = true;
            c.shakeA = (Math.PI / (30 + rnd() * 2)) * sign();
            c.shakeT = time;
            kill(c);
            tween(c, {scale: 0.85}, {d: 0.4, ease: E.sineIn});
        }
    }
    shakingCells = list;
}

const contourCache = new Map();
function makeContour(bits) {
    const id = JSON.stringify(bits);
    if (contourCache.has(id)) return contourCache.get(id);
    const R = 2;
    const pad = 4;
    const c = document.createElement("canvas");
    c.width = (bits.length * FULL + pad * 2) * R;
    c.height = (bits[0].length * FULL + pad * 2) * R;
    const g = c.getContext("2d");
    g.scale(R, R);
    // Port of ShapeContourBlock / ShapeCountourCorner: every block is four quadrants, and each
    // quadrant picks its shape by which neighbours are empty (rounded, straight, inverse or full).
    const empty = (i, j) => !(bits[i] && bits[i][j]);
    const S2 = FULL / 2;
    const TH = S2 * 0.8;
    const rB = -TH * 0.7;
    const r1 = TH - TH * 0.7;
    const r2 = S2 - TH;
    const quadType = (top, left, topLeft) =>
        top && left ? "rounded" : top ? "horizontal" : left ? "vertical" : topLeft ? "inverse" : "full";
    const fillQuad = type => {
        switch (type) {
            case "rounded":
                g.moveTo(0, 0);
                g.lineTo(-TH, 0);
                g.lineTo(-TH, rB);
                g.arcTo(-TH, -TH, rB, -TH, r1);
                g.lineTo(0, -TH);
                g.closePath();
                break;
            case "horizontal":
                g.rect(-S2, -TH, S2, TH);
                break;
            case "vertical":
                g.rect(-TH, -S2, TH, S2);
                break;
            case "inverse":
                g.moveTo(0, 0);
                g.lineTo(-S2, 0);
                g.lineTo(-S2, -TH);
                g.arcTo(-TH, -TH, -TH, -S2, r2);
                g.lineTo(0, -S2);
                g.closePath();
                break;
            default:
                g.rect(-S2, -S2, S2, S2);
        }
    };
    const strokeQuad = type => {
        switch (type) {
            case "rounded":
                g.moveTo(-TH, 0);
                g.lineTo(-TH, rB);
                g.arcTo(-TH, -TH, rB, -TH, r1);
                g.lineTo(0, -TH);
                break;
            case "horizontal":
                g.moveTo(-S2, -TH);
                g.lineTo(0, -TH);
                break;
            case "vertical":
                g.moveTo(-TH, -S2);
                g.lineTo(-TH, 0);
                break;
            case "inverse":
                g.moveTo(-S2, -TH);
                g.arcTo(-TH, -TH, -TH, -S2, r2);
                break;
        }
    };
    const eachQuad = draw =>
        bits.forEach((col, i) =>
            col.forEach((bit, j) => {
                if (!bit) return;
                const l = empty(i - 1, j);
                const r = empty(i + 1, j);
                const t = empty(i, j - 1);
                const b = empty(i, j + 1);
                const quads = [
                    quadType(t, l, empty(i - 1, j - 1)),
                    quadType(r, t, empty(i + 1, j - 1)),
                    quadType(b, r, empty(i + 1, j + 1)),
                    quadType(l, b, empty(i - 1, j + 1))
                ];
                quads.forEach((type, k) => {
                    g.save();
                    g.translate(pad + i * FULL + S2, pad + j * FULL + S2);
                    g.rotate((k * Math.PI) / 2);
                    draw(type);
                    g.restore();
                });
            })
        );
    g.beginPath();
    eachQuad(fillQuad);
    g.fillStyle = "rgba(37, 47, 105, 0.72)";
    g.fill();
    g.beginPath();
    eachQuad(strokeQuad);
    g.strokeStyle = "#8195ff";
    g.lineWidth = 3;
    g.lineCap = "round";
    g.stroke();
    const out = {canvas: c, pad, w: c.width / R, h: c.height / R};
    contourCache.set(id, out);
    return out;
}

function showContour(bits, pos, isHint = false) {
    const x = pos.x * FULL;
    const y = pos.y * FULL;
    if (contour && contour.bits === bits && contour.visible && !isHint) {
        kill(contour);
        tween(contour, {x, y, alpha: 1}, {d: 0.15, ease: E.elasticOut(0.1)});
        return;
    }
    if (contour) kill(contour);
    contour = {bits, img: makeContour(bits), x, y, alpha: 0, visible: true, hint: isHint};
    tween(contour, {alpha: 1}, {d: isHint ? 0.5 : 0.2});
}

function hideHighlights() {
    if (contour && !contour.hint) contour = null;
    bombMark = null;
    setShaking([]);
}

let lastHighlight = "";
function highlightShape(shape) {
    const id = shape.position.x + ":" + shape.position.y;
    if (id === lastHighlight) return;
    lastHighlight = id;
    const info = field.shapeDropInfo(shape);
    if (!info) {
        if (contour) contour = null;
        setShaking([]);
        audio.stopShake();
        return;
    }
    showContour(shape.bits, shape.position);
    const shaking = info.erased.map(p => cells[p.x][p.y]).filter(Boolean);
    setShaking(shaking);
    if (shaking.length) audio.startShake();
    else audio.tick();
}

function highlightBomb(pos) {
    const id = "b" + pos.x + ":" + pos.y;
    if (id === lastHighlight) return;
    lastHighlight = id;
    if (!field.inside(pos)) {
        bombMark = null;
        setShaking([]);
        return;
    }
    bombMark = pos;
    setShaking(field.bombPositions(pos).map(p => cells[p.x][p.y]).filter(Boolean));
    audio.tick();
}

function onShapeDrop(info) {
    lastHighlight = "";
    hideHighlights();
    if (contour) contour = null;
    audio.stopShake();
    info.remaining.forEach(p => {
        const c = newCell(p, info.shape.color);
        cells[p.x][p.y] = c;
        tween(c, {scale: 1}, {d: 0.25, ease: E.backOut, from: {scale: 0.8}});
    });
    const b = info.bounds;
    const center = {
        x: FULL / 2 + ((b.minx + b.maxx) * FULL) / 2,
        y: FULL / 2 + ((b.miny + b.maxy) * FULL) / 2
    };
    if (info.erased.length) animateMatch(info, center);
    if (info.score) popupScore(center, info);
    if (info.bomb) bump(2, center);

    const combo = (info.lines + info.squares) * (info.matchesInRow || 1);
    if (info.erased.length) {
        if (info.bomb) return;
        if (combo > 1) audio.play(["combo_1", "combo_2", "combo_3"][Math.min(combo, 4) - 2]);
        else audio.play(pick(["shape_breaks_1", "shape_breaks_2", "shape_breaks_3"]));
    } else {
        audio.play("shape_place");
    }
}

function animateMatch(info, center) {
    const group = {dy: 0, alpha: 1};
    info.erased.forEach(p => {
        const bonus = bonuses[p.x][p.y];
        if (bonus) {
            bonuses[p.x][p.y] = null;
            collectBonus(p, bonus.type);
        }
        let c = cells[p.x][p.y];
        if (c) cells[p.x][p.y] = null;
        else c = newCell(p, info.shape?.color || FIELD_DEBRIS);
        kill(c);
        c.shaking = false;
        const a = Math.atan2(c.y - center.y, c.x - center.x);
        const dist = FULL * 4;
        tween(c, {x: c.x + Math.cos(a) * dist, y: c.y + Math.sin(a) * dist}, {d: 0.6});
        const s = rnd() * 0.5;
        tween(c, {rot: (rnd() - 0.5) * Math.PI * 3, scale: s}, {d: 0.8, ease: E.sineOut});
        debris.push({c, group});
    });
    shakingCells = shakingCells.filter(c => !debris.some(d => d.c === c));
    tween(group, {dy: -FULL / 2}, {d: 0.2, ease: E.sineOut}).then(() =>
        tween(group, {dy: FULL * 5, alpha: 0}, {d: 0.4, ease: E.sineIn}).then(() => removeGroup(group))
    );
}

function removeGroup(group) {
    for (let i = debris.length - 1; i >= 0; i--) if (debris[i].group === group) debris.splice(i, 1);
}

function popupScore(center, info) {
    const combo = (info.lines + info.squares) * (info.matchesInRow || 1);
    const inRow = info.matchesInRow || 0;
    const pop = {
        x: FX + center.x,
        y: FY + center.y,
        text: "" + info.score,
        sub: null,
        scale: 0,
        alpha: 1
    };
    if (combo > 1 || info.bomb) {
        pop.sub = info.bomb ? "BOOM" : `COMBO x${combo}`;
        pop.subColor = inRow > 1 ? "#F8E71C" : "#ffffff";
        pop.subScale = info.bomb ? 2 : inRow > 1 ? 1.5 : 1;
    }
    popups.push(pop);
    const s = Math.max(1, Math.min(3, info.score / 99));
    tween(pop, {scale: s}, {d: 0.5, ease: E.backOut});
    tween(pop, {y: pop.y - 100}, {d: 0.5});
    tween(pop, {alpha: 0}, {d: 0.5, delay: 0.5}).then(() => popups.splice(popups.indexOf(pop), 1));
}

function bump(m, center) {
    kill(fieldT);
    const a = rnd() * 2 * Math.PI;
    const mult = 1 - 1 / m;
    const r = 3 + mult * 100;
    fieldT.px = center.x;
    fieldT.py = center.y;
    fieldT.dx = r * Math.cos(a);
    fieldT.dy = r * Math.sin(a);
    fieldT.rot = a * 0.025;
    tween(fieldT, {dx: 0, dy: 0, rot: 0}, {d: 0.4 + mult, ease: E.elasticOut(0.3)});
}

function collectBonus(p, type) {
    const btn = buttonOf(type);
    const f = {
        img: btn.icon,
        x: FX + p.x * FULL + SIZE / 2,
        y: FY + p.y * FULL + SIZE / 2,
        size: 44,
        scale: 1,
        alpha: 1
    };
    flyers.push(f);
    audio.play("bonus_collected");
    tween(f, {scale: 2}, {d: 0.25, ease: E.sineOut});
    tween(f, {scale: 1.4}, {d: 0.25, delay: 0.25, ease: E.sineIn});
    tween(f, {y: f.y - 100}, {d: 0.05});
    tween(f, {x: btn.x, y: btn.y - 4}, {d: 0.45, delay: 0.05}).then(() => {
        flyers.splice(flyers.indexOf(f), 1);
        PU[type]++;
        savePU();
        popBadge(btn);
    });
}

function popBadge(btn) {
    kill(btn);
    tween(btn, {badge: 1}, {d: 0.3, ease: E.sineIn, from: {badge: 1.4}});
}

function burstConfetti() {
    for (let i = 0; i < 90; i++) {
        confetti.push({
            x: W / 2 + (rnd() - 0.5) * 120,
            y: FY - 20,
            vx: (rnd() - 0.5) * 900,
            vy: -300 - rnd() * 700,
            rot: rnd() * Math.PI,
            vr: (rnd() - 0.5) * 12,
            w: 8 + rnd() * 8,
            h: 5 + rnd() * 5,
            color: pick(COLORS).front,
            life: 2.6 + rnd()
        });
    }
}

// ---------------------------------------------------------------- view: tray
function slotPos(shape, slot) {
    const w = (shape.bits.length * FULL - SPACE) * TRAY_SCALE;
    const h = (shape.bits[0].length * FULL - SPACE) * TRAY_SCALE;
    return {x: SLOT_X0 + slot * SLOT_W + (SLOT_W - w) / 2, y: TRAY_Y + (TRAY_H - h) / 2};
}

function trayRefill() {
    const fresh = G.shapes.some(s => !trayViews.some(v => v.shape === s));
    if (fresh) {
        trayViews = G.shapes.map((shape, slot) => {
            const p = slotPos(shape, slot);
            const v = {shape, slot, x: p.x, y: p.y, scale: TRAY_SCALE, lift: 0, alpha: 1, pop: 0, en: 1};
            v.state = "tray";
            tween(v, {pop: 1}, {d: 0.35, delay: 0.05 + slot * 0.07, ease: E.backOut});
            return v;
        });
    }
    for (const v of trayViews) {
        const en = G.available.includes(v.shape) ? 1 : 0.3;
        if (v.en !== en) tween(v, {en}, {d: 0.2});
    }
}

function flyBack(v) {
    audio.play("shape_fly_back");
    audio.stopShake();
    v.shape.position = {x: 0, y: 0};
    const p = slotPos(v.shape, v.slot);
    kill(v);
    v.state = "fly";
    tween(v, {x: p.x, y: p.y, scale: TRAY_SCALE, lift: 0}, {d: 0.3, ease: E.sineOut}).then(() => {
        if (v.state === "fly") v.state = "tray";
    });
}

/** Breaks a shape into pieces that fly to `target` and vanish (ShapeView.dispose). */
function disposeShape(v, target) {
    const group = {dy: 0, alpha: 1};
    v.shape.bits.forEach((col, i) =>
        col.forEach((bit, j) => {
            if (!bit) return;
            const c = {
                x: v.x + i * FULL * v.scale - FX,
                y: v.y + j * FULL * v.scale - v.lift - FY,
                color: v.shape.color,
                scale: v.scale,
                rot: 0,
                alpha: 1
            };
            const delay = rnd() * 0.2;
            tween(
                c,
                {x: target.x - FX - SIZE / 2, y: target.y - FY - SIZE / 2, rot: (rnd() - 0.5) * Math.PI * 3, scale: 0},
                {d: 0.45, delay}
            );
            debris.push({c, group});
        })
    );
    v.state = "gone";
    tween(group, {alpha: 0}, {d: 0.3, delay: 0.35}).then(() => removeGroup(group));
}

// ---------------------------------------------------------------- view: bin
const binTarget = () => ({x: BIN_X, y: BIN_BOTTOM - 113 * bin.scale * 0.5 - bin.lift});
function overBin(p) {
    if (G.removeCount < 1) return false;
    const w = 97.6 * BIN_SCALE * 3;
    const h = 113.4 * BIN_SCALE * 2.6;
    const cy = BIN_BOTTOM - 113.4 * BIN_SCALE * 0.5;
    return Math.abs(p.x - BIN_X) < w / 2 && Math.abs(p.y - cy) < h / 2;
}
function binOpen() {
    if (bin.open) return;
    bin.open = true;
    kill(bin);
    audio.play("bin_open");
    tween(bin, {lift: 70, scale: BIN_SCALE * 1.8, cap: -Math.PI / 4, alpha: 1}, {d: 0.3, ease: E.sineOut});
}
function binClose() {
    if (!bin.open) return;
    bin.open = false;
    kill(bin);
    tween(bin, {lift: 0, scale: BIN_SCALE, cap: 0, alpha: G.removeCount > 0 ? 1 : 0}, {d: 0.3, ease: E.sineOut});
}
function updateBin() {
    if (bin.open) return;
    const alpha = G.removeCount > 0 && !G.over ? 1 : 0;
    if (bin.alpha !== alpha) tween(bin, {alpha}, {d: 0.3});
}
async function binClick() {
    const shape = shapeForRemoval();
    const v = shape && trayViews.find(t => t.shape === shape && t.state === "tray");
    if (!v) {
        kill(bin);
        tween(bin, {dy: -15}, {d: 0.1, ease: E.sineOut}).then(() => tween(bin, {dy: 0}, {d: 0.1, ease: E.sineIn}));
        return;
    }
    G.busy = true;
    binOpen();
    v.state = "fly";
    await wait(0.25);
    const t = binTarget();
    await tween(v, {x: t.x - 20, y: t.y - 40}, {d: 0.3, ease: E.sineOut});
    audio.play("bin_disposes_shape");
    disposeShape(v, binTarget());
    await wait(0.35);
    binClose();
    removeShape(shape);
    G.busy = false;
}

// ---------------------------------------------------------------- game lifecycle
function newGame() {
    field.reset();
    for (let x = 0; x < N; x++) {
        cells[x].fill(null);
        bonuses[x].fill(null);
    }
    debris.length = 0;
    popups.length = 0;
    contour = null;
    bombMark = null;
    shakingCells = [];
    Object.assign(G, {over: false, busy: false, score: 0, shownScore: 0, bestBeaten: false});
    Object.assign(G, {matches: 0, inRow: 0, moves: 0, removeCount: 1, shapes: [], available: []});
    PU.selected = null;
    trayViews = [];
    kill(fieldT);
    Object.assign(fieldT, {px: FIELD_W / 2, py: FIELD_W / 2, dx: 0, rot: 0});
    tween(fieldT, {alpha: 1, dy: 0}, {d: 0.5, ease: E.backOut, from: {alpha: 0, dy: -40}});
    kill(bin);
    Object.assign(bin, {lift: 0, scale: BIN_SCALE, cap: 0, open: false, dy: 0, alpha: 0});
    G.playing = true;
    updateBin();
    G.shapes = [0, 1, 2].map(randomShape);
    updateAvailable();
    trayRefill();
}

async function gameOver() {
    G.over = true;
    cancelDrag();
    lastHighlight = "";
    hideHighlights();
    contour = null;
    audio.stopShake();
    await wait(0.35);
    audio.play("no_moves_shaking");
    trayViews.forEach(v => tween(v, {alpha: 0}, {d: 0.5}));
    tween(bin, {alpha: 0}, {d: 0.4});
    await wait(0.6);
    audio.play("end_game");

    const group = {dy: 0, alpha: 1};
    let maxDelay = 0;
    const falling = [];
    for (let x = 0; x < N; x++) {
        for (let y = 0; y < N; y++) {
            const c = cells[x][y];
            if (!c) continue;
            c.bonus = bonuses[x][y]?.type;
            cells[x][y] = null;
            bonuses[x][y] = null;
            kill(c);
            const delay = rnd() * 0.5;
            maxDelay = Math.max(maxDelay, delay);
            tween(c, {scale: 1.15}, {d: 0.3, delay, ease: E.sineIn}).then(() =>
                tween(c, {scale: 1}, {d: 0.3, ease: E.sineOut})
            );
            falling.push(c);
            debris.push({c, group});
        }
    }
    falling.forEach(c =>
        tween(c, {y: c.y + FIELD_W * 2, rot: sign() * Math.PI * 0.7}, {d: 0.6, delay: maxDelay + rnd() * 0.3, ease: E.sineIn})
    );
    tween(fieldT, {dy: FIELD_W * 0.6, alpha: 0, rot: sign() * 0.08}, {d: 0.7, delay: maxDelay, ease: E.backIn});
    Object.assign(fieldT, {px: FIELD_W / 2, py: FIELD_W / 2});
    await wait(maxDelay + 1.1);
    removeGroup(group);

    const isBest = G.score > G.best;
    if (isBest) {
        G.best = G.score;
        localStorage.setItem(LS + "best", "" + G.best);
    }
    document.getElementById("go-score").textContent = G.score;
    document.getElementById("go-best").textContent = G.best;
    document.getElementById("go-newbest").style.display = isBest && G.score > 0 ? "" : "none";
    document.getElementById("gameover").classList.remove("hidden");
}

// ---------------------------------------------------------------- input
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
let viewScale = 1;

function toStage(e) {
    const r = canvas.getBoundingClientRect();
    return {x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height};
}
const insideField = p => p.x >= FX && p.y >= FY && p.x < FX + FIELD_W && p.y < FY + FIELD_W;
const gridAt = (p, offsetY = 0) => ({
    x: Math.floor((p.x - FX) / FULL),
    y: Math.floor((p.y - offsetY - FY) / FULL)
});

function cancelDrag() {
    if (!drag) return;
    if (drag.kind === "shape" && drag.v.state === "drag") flyBack(drag.v);
    drag = null;
    binClose();
    audio.stopShake();
}

function startShapeDrag(v, p, e, dotShape = false) {
    if (contour?.hint) contour = null;
    lastHighlight = "";
    kill(v);
    v.state = "drag";
    v.pop = 1;
    const lift = e.pointerType === "touch" ? SIZE * 2 : SIZE;
    const off = dotShape ? {x: SIZE / 4, y: SIZE / 4} : {x: p.x - v.x, y: p.y - v.y};
    drag = {kind: "shape", v, off, id: e.pointerId, dot: dotShape};
    tween(v, {scale: 1}, {d: 0.2, ease: E.backOut});
    tween(v, {lift}, {d: 0.3, ease: E.sineOut});
    moveShape(p);
    updateDrag();
}

function moveShape(p) {
    const {v, off} = drag;
    v.x = p.x - off.x;
    v.y = p.y - off.y;
    drag.p = p;
    if (!drag.dot) {
        if (overBin(p)) binOpen();
        else binClose();
    }
}

function selectPowerup(type) {
    const btn = buttonOf(type);
    if (PU[type] < 1) {
        kill(btn);
        tween(btn, {dx: 8}, {d: 0.05}).then(() =>
            tween(btn, {dx: 0}, {d: 0.4, ease: E.elasticOut(0.2)})
        );
        return;
    }
    if (type === "shuffle") {
        PU.selected = null;
        PU.shuffle--;
        savePU();
        audio.play("shuffle_shapes");
        if (contour?.hint) contour = null;
        renewShapes();
        return;
    }
    PU.selected = PU.selected === type ? null : type;
    if (PU.selected === "bomb") audio.play("bomb_click");
}

canvas.addEventListener("pointerdown", e => {
    if (!G.playing || G.over || G.busy || drag) return;
    audio.unlock();
    const p = toStage(e);
    canvas.setPointerCapture?.(e.pointerId);

    const btn = buttons.find(b => Math.hypot(p.x - b.x, p.y - b.y) < 46);
    if (btn) {
        drag = {kind: "button", btn, start: p, id: e.pointerId};
        kill(btn);
        tween(btn, {scale: 0.9}, {d: 0.1});
        return;
    }
    const v = trayViews.find(
        t =>
            t.state === "tray" &&
            p.x >= SLOT_X0 + t.slot * SLOT_W &&
            p.x < SLOT_X0 + (t.slot + 1) * SLOT_W &&
            p.y >= TRAY_Y - 10 &&
            p.y < TRAY_Y + TRAY_H
    );
    if (v) {
        PU.selected = null;
        startShapeDrag(v, p, e);
        return;
    }
    if (bin.alpha > 0.5 && overBin(p) && !PU.selected) {
        binClick();
        return;
    }
    if (PU.selected && insideField(p)) {
        drag = {kind: "power", type: PU.selected, start: p, id: e.pointerId, moved: false};
        return;
    }
    PU.selected = null;
});

canvas.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = toStage(e);
    if (drag.kind === "button") {
        const {btn} = drag;
        if ((btn.type === "bomb" || btn.type === "dot") && PU[btn.type] > 0 && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 12) {
            tween(btn, {scale: 1}, {d: 0.15});
            PU.selected = btn.type;
            drag = {kind: "power", type: btn.type, start: drag.start, id: e.pointerId, moved: false};
        } else {
            return;
        }
    }
    if (drag.kind === "power") {
        if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 12) return;
        drag.moved = true;
        if (drag.type === "dot") {
            const shape = new BlockShape(TEMPLATES.DOT);
            const v = {shape, slot: 1, x: p.x, y: p.y, scale: 0.6, lift: 0, alpha: 1, pop: 1, en: 1, state: "drag"};
            startShapeDrag(v, p, e, true);
            return;
        }
        drag.kind = "bomb";
        drag.icon = {img: "bomb", x: p.x, y: p.y, size: 80, scale: 1, alpha: 0};
        flyers.push(drag.icon);
        tween(drag.icon, {alpha: 1}, {d: 0.2});
    }
    if (drag.kind === "bomb") {
        drag.icon.x = p.x;
        drag.icon.y = p.y - 56;
        drag.p = p;
        return;
    }
    if (drag.kind === "shape") moveShape(p);
});

function pointerEnd(e, cancelled = false) {
    if (!drag || e.pointerId !== drag.id) return;
    updateDrag();
    const d = drag;
    drag = null;
    const p = toStage(e);
    audio.stopShake();
    lastHighlight = "";
    if (d.kind === "button") {
        tween(d.btn, {scale: 1}, {d: 0.15, ease: E.backOut});
        if (!cancelled && Math.hypot(p.x - d.btn.x, p.y - d.btn.y) < 60) selectPowerup(d.btn.type);
        return;
    }
    if (d.kind === "power") {
        // a tap on the board with a power-up selected
        if (cancelled) return;
        if (d.type === "bomb") bombAt(gridAt(p));
        else dotAt(gridAt(p));
        return;
    }
    if (d.kind === "bomb") {
        flyers.splice(flyers.indexOf(d.icon), 1);
        hideHighlights();
        const pos = gridAt({x: p.x, y: p.y - 56});
        if (cancelled || !field.inside(pos)) PU.selected = null;
        else bombAt(pos);
        return;
    }
    if (d.kind === "shape") {
        const {v} = d;
        if (d.dot) {
            hideHighlights();
            v.state = "gone";
            if (!cancelled) dotAt(v.shape.position);
            else PU.selected = null;
            return;
        }
        if (!cancelled && overBin(p)) {
            binClose();
            audio.play("bin_disposes_shape");
            disposeShape(v, p);
            hideHighlights();
            removeShape(v.shape);
            return;
        }
        binClose();
        if (!cancelled && putShape(v.shape)) {
            v.state = "gone";
            trayViews = trayViews.filter(t => t !== v);
        } else {
            hideHighlights();
            flyBack(v);
        }
    }
}
canvas.addEventListener("pointerup", e => pointerEnd(e));
canvas.addEventListener("pointercancel", e => pointerEnd(e, true));
canvas.addEventListener("contextmenu", e => e.preventDefault());

// While dragging, recompute the board position every frame: the lift animates under a still finger.
function updateDrag() {
    if (!drag) return;
    if (drag.kind === "shape") {
        const {v} = drag;
        const pos = {
            x: Math.round((v.x - FX) / FULL),
            y: Math.round((v.y - v.lift - FY) / FULL)
        };
        if (drag.dot) {
            pos.x = Math.floor((v.x + SIZE / 2 - FX) / FULL);
            pos.y = Math.floor((v.y - v.lift + SIZE / 2 - FY) / FULL);
        }
        v.shape.position = pos;
        highlightShape(v.shape);
    } else if (drag.kind === "bomb" && drag.p) {
        highlightBomb(gridAt({x: drag.p.x, y: drag.p.y - 56}));
    }
}

// ---------------------------------------------------------------- rendering
const images = {};
function loadImages(names) {
    return Promise.all(
        names.map(
            name =>
                new Promise(res => {
                    const img = new Image();
                    img.onload = img.onerror = () => res();
                    img.src = `assets/${name}.svg`;
                    images[name] = img;
                })
        )
    );
}

function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
}

/** Draws a block with its top-left at the current origin (CellSprite). */
function drawCell(color, scale = 1, rot = 0) {
    ctx.save();
    ctx.translate(SIZE / 2, SIZE / 2);
    if (rot) ctx.rotate(rot);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.translate(-SIZE / 2, -SIZE / 2);
    ctx.fillStyle = color.bg;
    rrect(0, 5, SIZE, SIZE - 5, 8);
    ctx.fillStyle = color.front;
    rrect(0, 0, SIZE, SIZE - 5, 8);
    ctx.restore();
}

function drawBonus(type, scale) {
    const img = images[{dot: "field-block", bomb: "field-bomb", shuffle: "field-replace"}[type]];
    if (!img?.complete) return;
    const s = 40 * scale;
    ctx.drawImage(img, SIZE / 2 - s / 2, (SIZE - 5) / 2 - s / 2, s, s);
}

function drawImageC(name, x, y, size, alpha = 1) {
    const img = images[name];
    if (!img?.complete || alpha <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
    ctx.globalAlpha = 1;
}

function drawHUD() {
    drawImageC("cup-gold", FX + 18, 50, 36);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#f9e15f";
    ctx.font = `bold 26px ${FONT}`;
    ctx.fillText("" + Math.max(G.best, G.bestBeaten ? G.score : 0), FX + 44, 52);
    ctx.textAlign = "center";
    ctx.fillStyle = G.bestBeaten ? "#f9e15f" : "#ffffff";
    ctx.font = `bold 46px ${FONT}`;
    ctx.fillText("" + Math.round(G.shownScore), W / 2, 52);

    for (const b of buttons) {
        const count = PU[b.type];
        const selected = PU.selected === b.type;
        ctx.save();
        ctx.translate(b.x + b.dx, b.y);
        ctx.scale(b.scale, b.scale);
        ctx.globalAlpha = count > 0 ? 1 : 0.45;
        const bg = images[selected ? "btn-bg-selected" : "btn-bg"];
        if (bg?.complete) ctx.drawImage(bg, -42, -42, 84, 84);
        const icon = images[b.icon];
        if (icon?.complete) ctx.drawImage(icon, -36, -40, 72, 72);
        ctx.globalAlpha = 1;
        if (count > 0) {
            ctx.translate(30, 28);
            ctx.scale(b.badge, b.badge);
            const label = "" + count;
            ctx.font = `bold 18px ${FONT}`;
            const w = Math.max(30, ctx.measureText(label).width + 16);
            ctx.fillStyle = "#db4850";
            ctx.strokeStyle = "#1d1f36";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(-w / 2, -15, w, 30, 15) : ctx.arc(0, 0, 15, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#fff";
            ctx.textAlign = "center";
            ctx.fillText(label, 0, 1);
        }
        ctx.restore();
    }
}

function drawField() {
    ctx.save();
    ctx.globalAlpha = fieldT.alpha;
    ctx.translate(FX + fieldT.px + fieldT.dx, FY + fieldT.py + fieldT.dy);
    ctx.rotate(fieldT.rot);
    ctx.translate(-fieldT.px, -fieldT.py);

    for (let x = 0; x < N; x++) {
        for (let y = 0; y < N; y++) {
            const row = Math.floor(x / 3);
            const col = Math.floor(y / 3);
            const even = row === col || (row % 2 === 0 && col % 2 === 0);
            ctx.fillStyle = even ? STYLE.bg1 : STYLE.bg2;
            rrect(x * FULL, y * FULL, SIZE, SIZE, 4);
        }
    }

    if (contour && contour.visible) {
        const a = contour.hint ? 0.55 + 0.45 * Math.sin(time * 5) : 1;
        ctx.globalAlpha = fieldT.alpha * contour.alpha * a;
        const {canvas: img, pad, w, h} = contour.img;
        ctx.drawImage(img, contour.x - pad, contour.y - pad, w, h);
        ctx.globalAlpha = fieldT.alpha;
    }

    for (let x = 0; x < N; x++) {
        for (let y = 0; y < N; y++) {
            const c = cells[x][y];
            const b = bonuses[x][y];
            if (!c && !b) continue;
            ctx.save();
            ctx.translate(x * FULL, y * FULL);
            if (c) {
                const rot = c.shaking ? c.shakeA * Math.sin(((time - c.shakeT) * Math.PI) / 0.1) : c.rot;
                drawCell(c.color, c.scale, rot);
            }
            if (b) drawBonus(b.type, b.scale * (c ? c.scale : 1));
            ctx.restore();
        }
    }

    if (bombMark) {
        const x0 = Math.max(0, bombMark.x - 1);
        const y0 = Math.max(0, bombMark.y - 1);
        const x1 = Math.min(N, bombMark.x + 2);
        const y1 = Math.min(N, bombMark.y + 2);
        ctx.strokeStyle = STYLE.explode;
        ctx.lineWidth = 3;
        ctx.globalAlpha = fieldT.alpha * (0.6 + 0.4 * Math.sin(time * 12));
        ctx.beginPath();
        ctx.rect(x0 * FULL - 2, y0 * FULL - 2, (x1 - x0) * FULL + 3, (y1 - y0) * FULL + 3);
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * The dragged shape's shadow (ShapeView.init): every block as one rounded outline, blurred
 * as a whole. It is drawn into a cached canvas, so blocks don't get darker where they overlap.
 * The blur uses canvas shadows rather than ctx.filter, which Safari lacks: the outline is drawn
 * off-canvas and only its shadow lands on the canvas.
 */
const shadowCache = new Map();
function makeShadow(bits) {
    const id = JSON.stringify(bits);
    if (shadowCache.has(id)) return shadowCache.get(id);
    const R = 2;
    const pad = 16;
    const w = bits.length * FULL + pad * 2;
    const h = bits[0].length * FULL + pad * 2;
    const c = document.createElement("canvas");
    c.width = w * R;
    c.height = h * R;
    const g = c.getContext("2d");
    const away = c.width + 100;
    g.shadowColor = "#000";
    g.shadowBlur = 10 * R;
    g.shadowOffsetX = away;
    g.fillStyle = "#000";
    g.beginPath();
    const r = (FULL / 3) * R;
    bits.forEach((col, i) =>
        col.forEach((bit, j) => {
            if (!bit) return;
            const x = (pad + i * FULL) * R - away;
            const y = (pad + j * FULL) * R;
            const s = FULL * R;
            g.moveTo(x + r, y);
            g.arcTo(x + s, y, x + s, y + s, r);
            g.arcTo(x + s, y + s, x, y + s, r);
            g.arcTo(x, y + s, x, y, r);
            g.arcTo(x, y, x + s, y, r);
            g.closePath();
        })
    );
    g.fill();
    const out = {canvas: c, pad, w, h};
    shadowCache.set(id, out);
    return out;
}

function drawShapeView(v) {
    const s = v.scale;
    const bits = v.shape.bits;
    const ox = v.x;
    const oy = v.y - v.lift;
    ctx.save();
    ctx.globalAlpha = v.alpha * v.en;
    if (v.pop !== 1) {
        const cx = ox + ((bits.length * FULL) / 2) * s;
        const cy = oy + ((bits[0].length * FULL) / 2) * s;
        ctx.translate(cx, cy);
        ctx.scale(v.pop, v.pop);
        ctx.translate(-cx, -cy);
    }
    if (v.state === "drag") {
        const sh = makeShadow(bits);
        const a = ctx.globalAlpha;
        ctx.globalAlpha = a * 0.3;
        ctx.drawImage(sh.canvas, ox + (3 - sh.pad) * s, oy + (8 - sh.pad) * s, sh.w * s, sh.h * s);
        ctx.globalAlpha = a;
    }
    bits.forEach((col, i) =>
        col.forEach((bit, j) => {
            if (!bit) return;
            ctx.save();
            ctx.translate(ox + i * FULL * s, oy + j * FULL * s);
            ctx.scale(s, s);
            drawCell(v.shape.color);
            ctx.restore();
        })
    );
    ctx.restore();
}

function drawBin() {
    if (bin.alpha <= 0.01) return;
    const body = images.bin;
    const cap = images.bin_cap;
    if (!body?.complete || !cap?.complete) return;
    ctx.save();
    ctx.globalAlpha = bin.alpha;
    ctx.translate(BIN_X, BIN_BOTTOM - bin.lift + bin.dy);
    ctx.scale(bin.scale, bin.scale);
    ctx.drawImage(body, -48.8, -113.4, 97.6, 113.4);
    ctx.translate(-56, -113.4);
    ctx.rotate(bin.cap);
    ctx.drawImage(cap, 0, -24, 112, 24);
    ctx.restore();
}

function draw() {
    ctx.setTransform(viewScale * dpr, 0, 0, viewScale * dpr, 0, 0);
    ctx.fillStyle = STYLE.screen;
    ctx.fillRect(0, 0, W, H);

    drawHUD();
    drawField();
    for (const v of trayViews) if (v.state === "tray" || v.state === "fly") drawShapeView(v);
    drawBin();

    for (const {c, group} of debris) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, group.alpha * c.alpha);
        ctx.translate(FX + c.x, FY + c.y + group.dy);
        drawCell(c.color, c.scale, c.rot);
        if (c.bonus) drawBonus(c.bonus, c.scale);
        ctx.restore();
    }

    if (drag?.kind === "shape") drawShapeView(drag.v);

    for (const f of flyers) drawImageC(f.img, f.x, f.y, f.size * f.scale, f.alpha);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const p of popups) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.scale(p.scale, p.scale);
        ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;
        ctx.font = `bold 42px ${FONT}`;
        ctx.fillStyle = "#ffffff";
        ctx.fillText(p.text, 0, 0);
        if (p.sub) {
            ctx.translate(0, 46 + (p.subScale - 1) * 20);
            ctx.scale(p.subScale, p.subScale);
            ctx.fillStyle = p.subColor;
            ctx.fillText(p.sub, 0, 0);
        }
        ctx.restore();
    }

    for (const c of confetti) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, c.life);
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.fillStyle = c.color;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.restore();
    }
}

function update(dt) {
    time += dt;
    stepTweens(dt);
    updateDrag();
    G.shownScore += (G.score - G.shownScore) * Math.min(1, dt * 10);
    if (Math.abs(G.score - G.shownScore) < 0.5) G.shownScore = G.score;
    for (let i = confetti.length - 1; i >= 0; i--) {
        const c = confetti[i];
        c.vy += 1400 * dt;
        c.vx *= 1 - 1.5 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.rot += c.vr * dt;
        c.life -= dt;
        if (c.life <= 0 || c.y > H + 40) confetti.splice(i, 1);
    }
}

// ---------------------------------------------------------------- boot
let dpr = 1;
function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    viewScale = Math.min(window.innerWidth / W, window.innerHeight / H);
    const stage = document.getElementById("stage");
    stage.style.width = W * viewScale + "px";
    stage.style.height = H * viewScale + "px";
    stage.style.setProperty("--u", viewScale);
    canvas.width = Math.round(W * viewScale * dpr);
    canvas.height = Math.round(H * viewScale * dpr);
}
window.addEventListener("resize", resize);
resize();

document.addEventListener("visibilitychange", () => {
    if (document.hidden) audio.suspend();
    else if (G.playing) audio.unlock();
});

const muteBtn = document.getElementById("mute");
muteBtn.classList.toggle("muted", audio.muted);
muteBtn.addEventListener("click", () => muteBtn.classList.toggle("muted", audio.toggle()));

document.getElementById("play").addEventListener("click", () => {
    audio.unlock();
    document.getElementById("start").classList.add("hidden");
    newGame();
});
document.getElementById("again").addEventListener("click", () => {
    audio.unlock();
    document.getElementById("gameover").classList.add("hidden");
    newGame();
});

loadImages([
    "bin",
    "bin_cap",
    "bomb",
    "btn-bg",
    "btn-bg-selected",
    "cup-gold",
    "field-block",
    "field-bomb",
    "field-replace",
    "powerup-ico-block",
    "powerup-ico-bomb",
    "powerup-ico-replace"
]);

let last = performance.now();
function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
