// Medieval deck shared by the card games in this series.
// Data: Latin suits (Coins, Cups, Swords, Batons) used by historical
// Spanish/Italian decks. Faces are painted procedurally on parchment-style
// canvases (no external images), in a consistent ink-and-gold taste.

export const SUITS = Object.freeze([
    Object.freeze({ id: "coins", label: "金貨", en: "Coins", color: "#b8860b", ink: "#8a5f12" }),
    Object.freeze({ id: "cups", label: "聖杯", en: "Cups", color: "#9c3d2e", ink: "#6e2a1f" }),
    Object.freeze({ id: "swords", label: "剣", en: "Swords", color: "#3d5a73", ink: "#263d4f" }),
    Object.freeze({ id: "batons", label: "杖", en: "Batons", color: "#4a6b35", ink: "#33491f" })
]);

export const TAROT_COURTS = Object.freeze([
    Object.freeze({ rank: 11, id: "jack", label: "ジャック" }),
    Object.freeze({ rank: 12, id: "knight", label: "騎士" }),
    Object.freeze({ rank: 13, id: "queen", label: "女王" }),
    Object.freeze({ rank: 14, id: "king", label: "王" })
]);

export const TRUMP_LABELS = Object.freeze([
    "", "魔術師", "女教皇", "女帝", "皇帝", "教皇", "恋人", "戦車", "力", "隠者",
    "運命の輪", "正義", "吊るされた男", "死神", "節制", "悪魔", "塔", "星", "月",
    "太陽", "審判", "世界"
]);

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI"];

export function romanNumeral(n) {
    return ROMAN[n] || String(n);
}

// 78-card tarot deck: 4 suits x (1..10 pips + Jack/Knight/Queen/King),
// trumps I..XXI, and the Fool (Excuse).
export function createTarotDeck() {
    const cards = [];
    for (const suit of SUITS) {
        for (let rank = 1; rank <= 10; rank += 1) {
            cards.push({ id: suit.id + "-" + rank, suit: suit.id, rank, kind: "pip", trump: 0, label: suit.label + rank });
        }
        for (const court of TAROT_COURTS) {
            cards.push({
                id: suit.id + "-" + court.id, suit: suit.id, rank: court.rank,
                kind: "court", court: court.id, trump: 0,
                label: suit.label + court.label
            });
        }
    }
    for (let trump = 1; trump <= 21; trump += 1) {
        cards.push({
            id: "trump-" + trump, suit: null, rank: 0, kind: "trump", trump,
            label: romanNumeral(trump) + " " + TRUMP_LABELS[trump]
        });
    }
    cards.push({ id: "fool", suit: null, rank: 0, kind: "fool", trump: 0, label: "愚者" });
    return cards;
}

// 48-card Spanish-style deck: 4 suits x ranks 1..12
// (10 = Sota, 11 = Caballo, 12 = Rey in the Spanish tradition).
export function createSpanishDeck() {
    const cards = [];
    for (const suit of SUITS) {
        for (let rank = 1; rank <= 12; rank += 1) {
            const court = rank === 10 ? "sota" : rank === 11 ? "caballo" : rank === 12 ? "rey" : null;
            cards.push({
                id: suit.id + "-" + rank, suit: suit.id, rank,
                kind: court ? "court" : "pip", court, trump: 0,
                label: suit.label + rank
            });
        }
    }
    return cards;
}

const CARD_W = 256;
const CARD_H = 384;

function suitById(id) {
    return SUITS.find((s) => s.id === id) || SUITS[0];
}

function parchmentBase(ctx) {
    ctx.fillStyle = "#ecdcb2";
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.fillStyle = "rgba(160,120,60,0.10)";
    for (let i = 0; i < 90; i += 1) {
        const x = (i * 37.7) % CARD_W;
        const y = (i * 53.3) % CARD_H;
        ctx.fillRect(x, y, 2.2, 2.2);
    }
    ctx.strokeStyle = "#7a4a21";
    ctx.lineWidth = 7;
    ctx.strokeRect(4, 4, CARD_W - 8, CARD_H - 8);
    ctx.strokeStyle = "#b8860b";
    ctx.lineWidth = 2;
    ctx.strokeRect(13, 13, CARD_W - 26, CARD_H - 26);
}

function cornerMark(ctx, text, x, y, align) {
    ctx.fillStyle = "#5a3418";
    ctx.font = "700 21px Georgia, 'Times New Roman', serif";
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.fillText(text, x, y);
}

function drawCoin(ctx, cx, cy, s) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, s, 0, Math.PI * 2);
    ctx.fillStyle = "#cfa93a";
    ctx.fill();
    ctx.lineWidth = s * 0.14;
    ctx.strokeStyle = "#8a5f12";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.62, 0, Math.PI * 2);
    ctx.lineWidth = s * 0.09;
    ctx.strokeStyle = "#8a5f12";
    ctx.stroke();
    ctx.fillStyle = "#8a5f12";
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function drawCup(ctx, cx, cy, s) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = suitById("cups").color;
    ctx.strokeStyle = suitById("cups").ink;
    ctx.lineWidth = s * 0.08;
    ctx.beginPath();
    ctx.moveTo(-s * 0.62, -s * 0.5);
    ctx.lineTo(s * 0.62, -s * 0.5);
    ctx.quadraticCurveTo(s * 0.55, s * 0.18, s * 0.16, s * 0.3);
    ctx.lineTo(s * 0.16, s * 0.62);
    ctx.lineTo(-s * 0.16, s * 0.62);
    ctx.lineTo(-s * 0.16, s * 0.3);
    ctx.quadraticCurveTo(-s * 0.55, s * 0.18, -s * 0.62, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, s * 0.66, s * 0.34, s * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-s * 0.62, -s * 0.5);
    ctx.lineTo(s * 0.62, -s * 0.5);
    ctx.stroke();
    ctx.restore();
}

function drawSword(ctx, cx, cy, s, flip) {
    ctx.save();
    ctx.translate(cx, cy);
    if (flip) ctx.rotate(Math.PI);
    ctx.fillStyle = suitById("swords").color;
    ctx.strokeStyle = suitById("swords").ink;
    ctx.lineWidth = s * 0.07;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.85);
    ctx.lineTo(s * 0.16, -s * 0.25);
    ctx.lineTo(s * 0.11, s * 0.28);
    ctx.lineTo(-s * 0.11, s * 0.28);
    ctx.lineTo(-s * 0.16, -s * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = suitById("swords").ink;
    ctx.fillRect(-s * 0.42, s * 0.28, s * 0.84, s * 0.13);
    ctx.fillRect(-s * 0.06, s * 0.36, s * 0.12, s * 0.3);
    ctx.beginPath();
    ctx.arc(0, s * 0.74, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function drawBaton(ctx, cx, cy, s, flip) {
    ctx.save();
    ctx.translate(cx, cy);
    if (flip) ctx.rotate(Math.PI);
    ctx.fillStyle = suitById("batons").color;
    ctx.strokeStyle = suitById("batons").ink;
    ctx.lineWidth = s * 0.08;
    ctx.beginPath();
    ctx.moveTo(-s * 0.14, -s * 0.85);
    ctx.quadraticCurveTo(-s * 0.34, -s * 0.2, -s * 0.22, s * 0.3);
    ctx.lineTo(-s * 0.13, s * 0.8);
    ctx.lineTo(s * 0.13, s * 0.8);
    ctx.lineTo(s * 0.22, s * 0.3);
    ctx.quadraticCurveTo(s * 0.34, -s * 0.2, s * 0.14, -s * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.26, -s * 0.18);
    ctx.lineTo(s * 0.26, -s * 0.18);
    ctx.moveTo(-s * 0.22, s * 0.22);
    ctx.lineTo(s * 0.22, s * 0.22);
    ctx.stroke();
    ctx.restore();
}

export function drawSuitGlyph(ctx, suitId, cx, cy, s, flip) {
    if (suitId === "coins") drawCoin(ctx, cx, cy, s * 0.62);
    else if (suitId === "cups") drawCup(ctx, cx, cy, s);
    else if (suitId === "swords") drawSword(ctx, cx, cy, s, flip);
    else drawBaton(ctx, cx, cy, s, flip);
}

const PIP_LAYOUTS = {
    1: [[0.5, 0.5]],
    2: [[0.5, 0.24], [0.5, 0.76]],
    3: [[0.5, 0.19], [0.5, 0.5], [0.5, 0.81]],
    4: [[0.29, 0.23], [0.71, 0.23], [0.29, 0.77], [0.71, 0.77]],
    5: [[0.29, 0.23], [0.71, 0.23], [0.5, 0.5], [0.29, 0.77], [0.71, 0.77]],
    6: [[0.29, 0.21], [0.71, 0.21], [0.29, 0.5], [0.71, 0.5], [0.29, 0.79], [0.71, 0.79]],
    7: [[0.29, 0.21], [0.71, 0.21], [0.5, 0.355], [0.29, 0.5], [0.71, 0.5], [0.29, 0.79], [0.71, 0.79]],
    8: [[0.29, 0.19], [0.71, 0.19], [0.29, 0.39], [0.71, 0.39], [0.29, 0.61], [0.71, 0.61], [0.29, 0.81], [0.71, 0.81]],
    9: [[0.29, 0.21], [0.5, 0.21], [0.71, 0.21], [0.29, 0.5], [0.5, 0.5], [0.71, 0.5], [0.29, 0.79], [0.5, 0.79], [0.71, 0.79]],
    10: [[0.29, 0.19], [0.71, 0.19], [0.5, 0.29], [0.29, 0.39], [0.71, 0.39], [0.29, 0.61], [0.71, 0.61], [0.5, 0.71], [0.29, 0.81], [0.71, 0.81]]
};

function paintPips(ctx, card) {
    const layout = PIP_LAYOUTS[card.rank] || PIP_LAYOUTS[1];
    const glyphSize = card.rank === 1 ? 62 : 40;
    layout.forEach((pos, index) => {
        const flip = (card.suit === "swords" || card.suit === "batons") && index % 2 === 1;
        drawSuitGlyph(ctx, card.suit, pos[0] * CARD_W, pos[1] * CARD_H, glyphSize, flip);
    });
}

function courtRole(card) {
    if (card.court === "king" || card.court === "rey" || card.rank === 14) return "king";
    if (card.court === "queen" || card.rank === 13) return "queen";
    if (card.court === "knight" || card.court === "caballo" || card.rank === 12) return "knight";
    return "jack";
}

function courtLetter(card) {
    return { king: "K", queen: "Q", knight: "C", jack: "J" }[courtRole(card)];
}

function courtLabelJa(card) {
    return { king: "王", queen: "女王", knight: "騎士", jack: "下僕" }[courtRole(card)];
}

function paintCourt(ctx, card) {
    const suit = suitById(card.suit);
    const cx = CARD_W / 2;
    const role = courtRole(card);
    const ink = "#3a2314";
    if (role === "queen") {
        ctx.fillStyle = "#f2e7c9";
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, 104, 42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
    ctx.fillStyle = suit.color;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 66, 305);
    ctx.lineTo(cx - 38, 152);
    ctx.lineTo(cx + 38, 152);
    ctx.lineTo(cx + 66, 305);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#b8860b";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 38, 152);
    ctx.lineTo(cx, 178);
    ctx.lineTo(cx + 38, 152);
    ctx.stroke();
    ctx.fillStyle = "#b8860b";
    ctx.fillRect(cx - 52, 214, 104, 11);
    ctx.beginPath();
    ctx.moveTo(cx - 26, 244);
    ctx.lineTo(cx, 262);
    ctx.lineTo(cx + 26, 244);
    ctx.stroke();
    if (role === "queen") {
        ctx.fillStyle = "#6e4520";
        ctx.fillRect(cx - 44, 118, 16, 62);
        ctx.fillRect(cx + 28, 118, 16, 62);
    }
    ctx.fillStyle = "#e8c39a";
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, 112, 33, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(cx - 11, 110, 3.4, 0, Math.PI * 2);
    ctx.arc(cx + 11, 110, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, 122, 9, 0.25, Math.PI - 0.25);
    ctx.stroke();
    if (role === "king") {
        ctx.fillStyle = "#5a3a20";
        ctx.beginPath();
        ctx.moveTo(cx - 24, 126);
        ctx.quadraticCurveTo(cx, 162, cx + 24, 126);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#b8860b";
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3;
        ctx.fillRect(cx - 44, 62, 88, 24);
        ctx.strokeRect(cx - 44, 62, 88, 24);
        for (const off of [-30, 0, 30]) {
            ctx.beginPath();
            ctx.moveTo(cx + off - 11, 64);
            ctx.lineTo(cx + off, 36);
            ctx.lineTo(cx + off + 11, 64);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx + off, 32, 6, 0, Math.PI * 2);
            ctx.fill();
        }
    } else if (role === "queen") {
        ctx.fillStyle = "#b8860b";
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3;
        ctx.fillRect(cx - 32, 70, 64, 18);
        ctx.strokeRect(cx - 32, 70, 64, 18);
        for (const off of [-20, 0, 20]) {
            ctx.beginPath();
            ctx.moveTo(cx + off - 8, 72);
            ctx.lineTo(cx + off, 52);
            ctx.lineTo(cx + off + 8, 72);
            ctx.closePath();
            ctx.fill();
        }
    } else if (role === "knight") {
        ctx.fillStyle = "#8b8f94";
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, 108, 37, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, 71);
        ctx.lineTo(cx, 104);
        ctx.stroke();
        ctx.save();
        ctx.translate(cx + 34, 62);
        ctx.rotate(-0.7);
        ctx.fillStyle = suit.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, 13, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = "#a98a5f";
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - 54, 246);
        ctx.lineTo(cx - 52, 214);
        ctx.lineTo(cx - 28, 200);
        ctx.lineTo(cx - 16, 182);
        ctx.lineTo(cx - 6, 200);
        ctx.lineTo(cx + 8, 220);
        ctx.lineTo(cx + 12, 252);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(cx - 24, 214, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#3a2314";
        for (let i = 0; i < 3; i += 1) {
            ctx.beginPath();
            ctx.moveTo(cx - 4 + i * 2, 204 + i * 14);
            ctx.lineTo(cx + 12 + i * 2, 216 + i * 14);
            ctx.lineTo(cx - 8 + i * 2, 220 + i * 14);
            ctx.closePath();
            ctx.fill();
        }
    } else {
        ctx.fillStyle = suit.color;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, 102, 38, Math.PI * 1.02, Math.PI * 1.98);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(cx - 44, 98, 88, 10);
    }
    drawSuitGlyph(ctx, card.suit, cx + 68, role === "knight" ? 248 : 222, role === "knight" ? 42 : 56, false);
    ctx.fillStyle = "#5a3418";
    ctx.font = "700 32px Georgia, 'Times New Roman', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(courtLabelJa(card), cx, CARD_H - 62);
}

function paintTrumpIcon(ctx, trump) {
    const cx = CARD_W / 2;
    const cy = 205;
    ctx.strokeStyle = "#5a3418";
    ctx.fillStyle = "#9c3d2e";
    ctx.lineWidth = 5;
    const line = (pts) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0] + cx, pts[0][1] + cy);
        for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0] + cx, pts[i][1] + cy);
        ctx.stroke();
    };
    if (trump === 21 || trump === 20) {
        ctx.beginPath(); ctx.arc(cx, cy, 52, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "#b8860b";
        for (let i = 0; i < 12; i += 1) {
            const a = (i / 12) * Math.PI * 2;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52, 8, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "#9c3d2e";
        ctx.beginPath(); ctx.arc(cx, cy, 26, 0, Math.PI * 2); ctx.fill();
    } else if (trump === 19 || trump === 17) {
        ctx.fillStyle = "#b8860b";
        ctx.beginPath(); ctx.arc(cx, cy, 28, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#8a5f12";
        for (let i = 0; i < 8; i += 1) {
            const a = (i / 8) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * 36, cy + Math.sin(a) * 36);
            ctx.lineTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
            ctx.stroke();
        }
    } else if (trump === 18) {
        ctx.fillStyle = "#3d5a73";
        ctx.beginPath(); ctx.arc(cx, cy, 44, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ecdcb2";
        ctx.beginPath(); ctx.arc(cx + 18, cy - 8, 36, 0, Math.PI * 2); ctx.fill();
    } else if (trump === 16) {
        ctx.strokeRect(cx - 34, cy - 58, 68, 116);
        line([[-34, -58], [0, -20], [34, -58]]);
        ctx.fillStyle = "#9c3d2e";
        ctx.fillRect(cx - 46, cy + 40, 26, 20);
        ctx.fillRect(cx + 24, cy + 66, 26, 20);
    } else if (trump === 15) {
        ctx.beginPath();
        ctx.moveTo(cx - 30, cy - 20); ctx.lineTo(cx - 52, cy - 58); ctx.lineTo(cx - 16, cy - 44);
        ctx.lineTo(cx + 16, cy - 44); ctx.lineTo(cx + 52, cy - 58); ctx.lineTo(cx + 30, cy - 20);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx - 26, cy - 20, 52, 70);
    } else if (trump === 13) {
        ctx.beginPath(); ctx.arc(cx - 16, cy - 52, 22, 0.4, Math.PI * 1.7); ctx.stroke();
        line([[cx - cx + -8, -52 + 10]]);
        line([[-30, 60], [18, -44]]);
        line([[18, -44], [52, -58]]);
    } else if (trump === 11 || trump === 1) {
        ctx.beginPath();
        ctx.moveTo(cx, 120);
        ctx.lineTo(cx + 13, 152);
        ctx.lineTo(cx, 172);
        ctx.lineTo(cx - 13, 152);
        ctx.closePath();
        ctx.fillStyle = "#3d5a73";
        ctx.fill();
        ctx.strokeRect(cx - 13, 172, 26, 120);
        ctx.fillStyle = "#9c3d2e";
        ctx.fillRect(cx - 40, 160, 80, 12);
    } else if (trump === 10) {
        ctx.beginPath(); ctx.arc(cx, cy, 50, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 4; i += 1) {
            const a = (i / 4) * Math.PI * 2 + 0.4;
            line([[Math.cos(a) * 14, Math.sin(a) * 14], [Math.cos(a) * 48, Math.sin(a) * 48]]);
        }
        ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.fillStyle = "#b8860b"; ctx.fill();
    } else if (trump === 8) {
        line([[0, -62], [0, 62]]);
        line([[-56, -44], [56, -44]]);
        line([[-56, -44], [-42, -8], [-70, -8], [-56, -44]]);
        line([[56, -44], [42, -8], [70, -8], [56, -44]]);
    } else if (trump === 6) {
        ctx.fillStyle = "#9c3d2e";
        ctx.beginPath();
        ctx.moveTo(cx, cy + 42);
        ctx.bezierCurveTo(cx - 58, cy - 6, cx - 30, cy - 52, cx, cy - 18);
        ctx.bezierCurveTo(cx + 30, cy - 52, cx + 58, cy - 6, cx, cy + 42);
        ctx.closePath();
        ctx.fill();
        line([[-52, -14], [52, 22]]);
    } else if (trump === 5) {
        ctx.beginPath(); ctx.arc(cx, cy - 30, 20, 0, Math.PI * 2); ctx.stroke();
        line([[0, -10], [0, 26]]);
        line([[0, 26], [-26, 66]]);
        line([[0, 26], [26, 66]]);
        line([[0, -2], [-34, 18]]);
        line([[0, -2], [34, 18]]);
    } else if (trump === 4) {
        ctx.fillRect(cx - 34, cy - 56, 68, 110);
        ctx.fillStyle = "#ecdcb2";
        ctx.fillRect(cx - 20, cy - 38, 40, 92);
        ctx.fillStyle = "#9c3d2e";
        ctx.fillRect(cx - 44, cy + 40, 88, 16);
    } else if (trump === 9) {
        ctx.strokeRect(cx - 18, cy - 30, 36, 58);
        ctx.beginPath(); ctx.moveTo(cx, cy - 46); ctx.lineTo(cx, cy - 30); ctx.stroke();
        ctx.fillStyle = "#b8860b";
        ctx.beginPath(); ctx.arc(cx, cy + 4, 12, 0, Math.PI * 2); ctx.fill();
    } else if (trump === 14) {
        ctx.beginPath();
        ctx.moveTo(cx - 22, cy - 54);
        ctx.lineTo(cx + 10, cy - 54);
        ctx.quadraticCurveTo(cx + 34, cy - 10, cx + 16, cy + 30);
        ctx.lineTo(cx + 16, cy + 62);
        ctx.lineTo(cx - 16, cy + 62);
        ctx.lineTo(cx - 16, cy + 30);
        ctx.quadraticCurveTo(cx - 34, cy - 10, cx - 22, cy - 54);
        ctx.closePath();
        ctx.fillStyle = "#3d5a73";
        ctx.fill();
        ctx.strokeStyle = "#263d4f";
        for (let i = 0; i < 3; i += 1) line([[-8 + i * 14, 10], [-16 + i * 14, 44]]);
    } else if (trump === 12) {
        ctx.beginPath(); ctx.arc(cx, cy - 34, 16, 0, Math.PI * 2); ctx.fillStyle = "#e8c39a"; ctx.fill();
        line([[0, -18], [0, 40]]);
        line([[0, 40], [-34, 72]]);
        line([[0, 40], [34, 72]]);
        line([[-40, -2], [40, -2]]);
        line([[-40, -2], [-52, -46]]);
        line([[40, -2], [52, -46]]);
    } else if (trump === 7) {
        ctx.beginPath(); ctx.arc(cx, cy + 14, 36, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 6; i += 1) {
            const a = (i / 6) * Math.PI * 2;
            line([[Math.cos(a) * 10, 14 + Math.sin(a) * 10], [Math.cos(a) * 34, 14 + Math.sin(a) * 34]]);
        }
        ctx.fillRect(cx - 30, cy - 62, 60, 16);
    } else if (trump === 2) {
        ctx.strokeRect(cx - 44, cy - 36, 40, 60);
        ctx.strokeRect(cx + 4, cy - 36, 40, 60);
        line([[0, -44], [0, 40]]);
        ctx.fillStyle = "#9c3d2e";
        ctx.fillRect(cx - 4, cy - 44, 8, 8);
    } else if (trump === 3) {
        ctx.fillStyle = "#b8860b";
        ctx.fillRect(cx - 36, cy - 16, 72, 34);
        for (let i = -1; i <= 1; i += 1) {
            ctx.beginPath();
            ctx.moveTo(cx + i * 26 - 10, cy - 14);
            ctx.lineTo(cx + i * 26, cy - 44);
            ctx.lineTo(cx + i * 26 + 10, cy - 14);
            ctx.closePath();
            ctx.fill();
        }
    } else {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 60);
        ctx.lineTo(cx + 16, cy - 20);
        ctx.lineTo(cx + 58, cy - 20);
        ctx.lineTo(cx + 24, cy + 6);
        ctx.lineTo(cx + 36, cy + 48);
        ctx.lineTo(cx, cy + 24);
        ctx.lineTo(cx - 36, cy + 48);
        ctx.lineTo(cx - 24, cy + 6);
        ctx.lineTo(cx - 58, cy - 20);
        ctx.lineTo(cx - 16, cy - 20);
        ctx.closePath();
        ctx.fillStyle = "#b8860b";
        ctx.fill();
    }
}

function paintTrump(ctx, card) {
    ctx.fillStyle = "#5a3418";
    ctx.font = "700 34px Georgia, 'Times New Roman', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(romanNumeral(card.trump), CARD_W / 2, 34);
    paintTrumpIcon(ctx, card.trump);
    ctx.font = "600 21px Georgia, 'Times New Roman', serif";
    ctx.fillText(TRUMP_LABELS[card.trump] || "", CARD_W / 2, CARD_H - 52);
}

function paintFool(ctx) {
    const cx = CARD_W / 2;
    ctx.fillStyle = "#9c3d2e";
    ctx.beginPath();
    ctx.moveTo(cx - 46, 196);
    ctx.quadraticCurveTo(cx - 50, 132, cx - 78, 128);
    ctx.quadraticCurveTo(cx - 44, 122, cx - 30, 142);
    ctx.quadraticCurveTo(cx - 8, 108, cx + 10, 138);
    ctx.quadraticCurveTo(cx + 28, 110, cx + 58, 134);
    ctx.quadraticCurveTo(cx + 44, 156, cx + 46, 196);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#b8860b";
    for (const p of [[cx - 78, 128], [cx + 10, 132], [cx + 58, 134]]) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 9, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = "#e8c39a";
    ctx.beginPath();
    ctx.arc(cx, 226, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#5a3418";
    ctx.font = "700 30px Georgia, 'Times New Roman', serif";
    ctx.textAlign = "center";
    ctx.fillText("0", cx, 40);
    ctx.font = "600 22px Georgia, 'Times New Roman', serif";
    ctx.fillText("愚者", cx, CARD_H - 54);
}

function makeCanvas() {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    return canvas;
}

export function makeCardFaceTexture(THREE, card) {
    const canvas = makeCanvas();
    const ctx = canvas.getContext("2d");
    parchmentBase(ctx);
    if (card.kind === "trump") {
        paintTrump(ctx, card);
    } else if (card.kind === "fool") {
        paintFool(ctx);
    } else if (card.kind === "court") {
        paintCourt(ctx, card);
        cornerMark(ctx, courtLetter(card), 24, 22, "left");
        cornerMark(ctx, courtLetter(card), CARD_W - 24, CARD_H - 44, "right");
    } else {
        paintPips(ctx, card);
        cornerMark(ctx, String(card.rank), 24, 22, "left");
        cornerMark(ctx, String(card.rank), CARD_W - 24, CARD_H - 44, "right");
        drawSuitGlyph(ctx, card.suit, 42, 56, 17, false);
        drawSuitGlyph(ctx, card.suit, CARD_W - 42, CARD_H - 56, 17, true);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

export function makeCardBackTexture(THREE) {
    const canvas = makeCanvas();
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#274434";
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.strokeStyle = "rgba(232,213,168,0.35)";
    ctx.lineWidth = 2;
    const step = 32;
    for (let x = -CARD_H; x < CARD_W + CARD_H; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + CARD_H, CARD_H);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + CARD_H, 0);
        ctx.lineTo(x, CARD_H);
        ctx.stroke();
    }
    ctx.fillStyle = "#274434";
    ctx.fillRect(10, 10, CARD_W - 20, CARD_H - 20);
    ctx.strokeStyle = "#b8860b";
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, CARD_W - 12, CARD_H - 12);
    const cx = CARD_W / 2;
    const cy = CARD_H / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.strokeStyle = "#b8860b";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fillStyle = "#b8860b";
    ctx.fill();
    ctx.strokeStyle = "#b8860b";
    for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
        ctx.lineTo(cx + Math.cos(a) * 56, cy + Math.sin(a) * 56);
        ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}