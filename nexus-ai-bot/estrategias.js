// web-app/estrategias.js
import { patrones } from "./patrones.js";

export const NOMBRES = [
  "Patrones de velas",      // 0
  "Soporte/Resistencia",    // 1
  "Medias EMA 9/21",        // 2
  "Bollinger + RSI",        // 3
  "MACD Histograma",        // 4 (NUEVA)
  "Estocástico Oscilador",  // 5 (NUEVA)
  "ADX Tendencia",          // 6 (NUEVA)
  "Ichimoku Cloud"          // 7 (NUEVA)
];

export const PLAZOS = [1, 2, 5];

const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const ema = (a, n) => {
  const k = 2 / (n + 1);
  const r = [a[0]];
  for (let i = 1; i < a.length; i++) r.push(a[i] * k + r[i - 1] * (1 - k));
  return r;
};

function rsi(c, n) {
  let g = 0, p = 0;
  for (let i = c.length - n; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) g += d; else p -= d;
  }
  return g + p ? 100 * g / (g + p) : 50;
}

// --- NUEVAS ESTRATEGIAS ---

// 4. MACD + Histograma
function macdStrategy(v) {
  const c = v.map(x => x.close);
  const ema12 = ema(c, 12);
  const ema26 = ema(c, 26);
  const macdLine = ema12.map((val, i) => val - ema26[i]);
  const signalLine = ema(macdLine, 9);
  
  const lastMacd = macdLine.at(-1);
  const lastSignal = signalLine.at(-1);
  const prevMacd = macdLine.at(-2);
  const prevSignal = signalLine.at(-2);
  
  const histogram = lastMacd - lastSignal;
  const prevHist = prevMacd - prevSignal;

  const up = (lastMacd > lastSignal && prevMacd <= prevSignal) || (histogram > 0 && histogram > prevHist);
  const down = (lastMacd < lastSignal && prevMacd >= prevSignal) || (histogram < 0 && histogram < prevHist);

  return { up, down, why: up ? "Cruce MACD o Histograma sube" : down ? "Cruce MACD o Histograma baja" : "Sin señal clara MACD" };
}

// 5. Estocástico Rápido
function stochStrategy(v) {
  const period = 14;
  const lows = v.slice(-period).map(x => x.low);
  const highs = v.slice(-period).map(x => x.high);
  const closes = v.map(x => x.close);
  
  const minLow = Math.min(...lows);
  const maxHigh = Math.max(...highs);
  const range = maxHigh - minLow;
  
  if (range === 0) return { up: false, down: false, why: "Rango plano" };
  
  const k = ((closes.at(-1) - minLow) / range) * 100;
  // Simplificación D
  const kPrev1 = ((closes.at(-2) - Math.min(...v.slice(-period-1, -1).map(x=>x.low))) / (Math.max(...v.slice(-period-1, -1).map(x=>x.high)) - Math.min(...v.slice(-period-1, -1).map(x=>x.low)))) * 100;
  const d = (k + kPrev1 + (k*0.8)) / 3; 

  const up = k < 20 && k > d; 
  const down = k > 80 && k < d; 

  return { up, down, why: up ? "Estocástico sobrevendido girando" : down ? "Estocástico sobrecomprado girando" : "Estocástico en zona neutra" };
}

// 6. ADX
function adxStrategy(v) {
  const period = 14;
  if (v.length < period + 1) return { up: false, down: false, why: "Datos insuficientes" };
  
  let trSum = 0, plusDM = 0, minusDM = 0;
  for (let i = v.length - period; i < v.length; i++) {
    const high = v[i].high, low = v[i].low, prevClose = v[i-1].close;
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    trSum += tr;
    
    const upMove = high - v[i-1].high;
    const downMove = v[i-1].low - low;
    if (upMove > downMove && upMove > 0) plusDM += upMove;
    if (downMove > upMove && downMove > 0) minusDM += downMove;
  }
  
  const atr = trSum / period;
  if (atr === 0) return { up: false, down: false, why: "Volatilidad cero" };
  
  const plusDI = (plusDM / atr) * 100;
  const minusDI = (minusDM / atr) * 100;
  const dx = Math.abs(plusDI - minusDI) / (plusDI + minusDI) * 100;
  const adxVal = dx; 
  
  const up = plusDI > minusDI && adxVal > 25;
  const down = minusDI > plusDI && adxVal > 25;

  return { up, down, why: up ? "Tendencia alcista fuerte (ADX>25)" : down ? "Tendencia bajista fuerte (ADX>25)" : "Tendencia débil o lateral" };
}

// 7. Ichimoku Cloud
function ichimokuStrategy(v) {
  if (v.length < 52) return { up: false, down: false, why: "Datos insuficientes Ichimoku" };
  
  const getMid = (arr) => (Math.max(...arr) + Math.min(...arr)) / 2;
  
  const high9 = Math.max(...v.slice(-9).map(x=>x.high));
  const low9 = Math.min(...v.slice(-9).map(x=>x.low));
  const tenkanSen = (high9 + low9) / 2;
  
  const high26 = Math.max(...v.slice(-26).map(x=>x.high));
  const low26 = Math.min(...v.slice(-26).map(x=>x.low));
  const kijunSen = (high26 + low26) / 2;
  
  const close = v.at(-1).close;
  
  const up = close > tenkanSen && tenkanSen > kijunSen;
  const down = close < tenkanSen && tenkanSen < kijunSen;

  return { up, down, why: up ? "Precio sobre Tenkan y Tenkan sobre Kijun" : down ? "Precio bajo Tenkan y Tenkan bajo Kijun" : "Señales mixtas Ichimoku" };
}

// --- NIVELES DE 15 MIN ---
export function niveles15(v) {
  const b = [];
  for (const x of v) {
    const t = Math.floor(x.timestamp / 900000), u = b.at(-1);
    if (u && u.t === t) {
      u.high = Math.max(u.high, x.high);
      u.low = Math.min(u.low, x.low);
    } else b.push({ t, high: x.high, low: x.low });
  }
  return momento => {
    const q = Math.floor(momento / 900000);
    let j = 0, h = b.length;
    while (j < h) {
      const m = (j + h) >> 1;
      b[m].t < q ? j = m + 1 : h = m;
    }
    const w = b.slice(Math.max(0, j - 48), j);
    if (w.length < 10) return null;
    const tol = media(w.map(x => x.high - x.low)) * 0.25;
    const giros = (k, gana) => w.filter((x, i) => i >= 2 && i < w.length - 2 && [-2, -1, 1, 2].every(d => gana(x[k], w[i + d][k]))).map(x => x[k]);
    const dobles = l => l.filter((x, i) => l.some((y, n) => n !== i && Math.abs(x - y) <= tol));
    return { tol, soportes: dobles(giros("low", (a, c) => a <= c)), resistencias: dobles(giros("high", (a, c) => a >= c)) };
  };
}

// --- FUNCIÓN PRINCIPAL DE ANÁLISIS ---
export function analiza(v, z) {
  const c = v.map(x => x.close);
  const u = v.at(-1);
  const cuerpo = Math.abs(u.close - u.open);
  const r = {};

  const pon = (n, sube, baja, si, no) => r[n] = { d: sube ? "UP" : baja ? "DOWN" : "NEUTRAL", why: sube || baja ? si : no };

  // 0. Patrones
  const hay = Object.entries(patrones(v.slice(-13)));
  const subeP = hay.filter(x => x[1] === "UP").length;
  const bajaP = hay.length - subeP;
  pon(NOMBRES[0], subeP > bajaP, bajaP > subeP, "Detectado: " + hay.map(x => x[0] + (x[1] === "UP" ? " ▲" : " ▼")).join(", "), hay.length ? "Patrones contradictorios" : "Ningún patrón");

  // 1. Soporte/Resistencia
  let s = false, b = false;
  if (z && cuerpo > 0) {
    const abajo = Math.min(u.open, u.close) - u.low;
    const arriba = u.high - Math.max(u.open, u.close);
    s = abajo >= 2 * cuerpo && abajo > arriba && z.soportes.some(l => u.low <= l + z.tol && u.close > l);
    b = arriba >= 2 * cuerpo && arriba > abajo && z.resistencias.some(l => u.high >= l - z.tol && u.close < l);
  }
  pon(NOMBRES[1], s, b, "Rechazo en zona 15m", "Sin rechazo clave");

  // 2. EMA
  const e9 = ema(c, 9), e21 = ema(c, 21);
  const atr = media(v.slice(-14).map(x => x.high - x.low));
  const dif = i => e9.at(i) - e21.at(i);
  const cruce = signo => [...Array(15).keys()].some(i => signo * dif(-i - 2) <= 0 && signo * dif(-i - 1) > 0);
  pon(NOMBRES[2], dif(-1) > 0.2 * atr && cruce(1) && u.low <= e9.at(-1) && u.close > e21.at(-1) && u.close > u.open,
    dif(-1) < -0.2 * atr && cruce(-1) && u.high >= e9.at(-1) && u.close < e21.at(-1) && u.close < u.open,
    "Retroceso tras cruce medias", "Sin retroceso válido");

  // 3. Bollinger + RSI
  const u20 = c.slice(-20), m = media(u20), ds = Math.sqrt(media(u20.map(x => (x - m) ** 2))), r14 = rsi(c, 14);
  pon(NOMBRES[3], u.close < m - 2 * ds && r14 < 30, u.close > m + 2 * ds && r14 > 70, "Fuera banda + RSI extremo", "Dentro bandas o RSI neutro");

  // 4. MACD
  const macdRes = macdStrategy(v);
  pon(NOMBRES[4], macdRes.up, macdRes.down, macdRes.why, "Sin señal MACD");

  // 5. Estocástico
  const stochRes = stochStrategy(v);
  pon(NOMBRES[5], stochRes.up, stochRes.down, stochRes.why, "Sin señal Estocástico");

  // 6. ADX
  const adxRes = adxStrategy(v);
  pon(NOMBRES[6], adxRes.up, adxRes.down, adxRes.why, "Sin señal ADX");

  // 7. Ichimoku
  const ichiRes = ichimokuStrategy(v);
  pon(NOMBRES[7], ichiRes.up, ichiRes.down, ichiRes.why, "Sin señal Ichimoku");

  return r;
}

// --- DECISIÓN FINAL CON CONFIANZA ---
export function decide(res
