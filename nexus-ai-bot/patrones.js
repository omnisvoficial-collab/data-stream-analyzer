// web-app/patrones.js
// Patrones de velas clásicos. Devuelve {nombre: "UP" | "DOWN"} solo para los presentes en la última vela.
export function patrones(v) {
    const [a, b, c] = v.slice(-3), previas = v.slice(-13, -3);
    const media = previas.reduce((s, x) => s + Math.abs(x.close - x.open), 0) / previas.length;
    
    const cuerpo = x => Math.abs(x.close - x.open);
    const rango = x => x.high - x.low;
    const arriba = x => x.high - Math.max(x.open, x.close);
    const abajo = x => Math.min(x.open, x.close) - x.low;
    const verde = x => x.close > x.open;
    const roja = x => x.close < x.open;
    const centro = x => (x.open + x.close) / 2;
    const grande = x => cuerpo(x) > media;
    
    // tendencia previa: necesaria para los patrones de giro
    const bajaba = b.close < v.at(-8).close;
    const subia = b.close > v.at(-8).close;
    
    const r = {};
    const pon = (n, d) => r[n] = d;
    
    if (!media || !rango(c)) return r;
    
    // Martillo y Hombre Colgado
    const martillo = cuerpo(c) > 0 && abajo(c) >= 2 * cuerpo(c) && arriba(c) <= cuerpo(c) * 0.5;
    const invertido = cuerpo(c) > 0 && arriba(c) >= 2 * cuerpo(c) && abajo(c) <= cuerpo(c) * 0.5;
    
    if (martillo && bajaba) pon("Martillo", "UP");
    if (martillo && subia) pon("Hombre colgado", "DOWN");
    if (invertido && bajaba) pon("Martillo invertido", "UP");
    if (invertido && subia) pon("Estrella fugaz", "DOWN");
    
    // Envolventes
    if (roja(b) && verde(c) && c.open <= b.close && c.close > b.open) pon("Envolvente alcista", "UP");
    if (verde(b) && roja(c) && c.open >= b.close && c.close < b.open) pon("Envolvente bajista", "DOWN");
    
    // Harami
    if (roja(b) && grande(b) && verde(c) && c.open >= b.close && c.close < b.open && cuerpo(c) < cuerpo(b) * 0.5) pon("Harami alcista", "UP");
    if (verde(b) && grande(b) && roja(c) && c.open <= b.close && c.close > b.open && cuerpo(c) < cuerpo(b) * 0.5) pon("Harami bajista", "DOWN");
    
    // Línea Penetrante y Nube Oscura
    if (roja(b) && grande(b) && verde(c) && c.open <= b.close && c.close > centro(b) && c.close <= b.open) pon("Línea penetrante", "UP");
    if (verde(b) && grande(b) && roja(c) && c.open >= b.close && c.close < centro(b) && c.close >= b.open) pon("Nube oscura", "DOWN");
    
    // Estrellas (Mañana/Tarde)
    if (roja(a) && grande(a) && cuerpo(b) < cuerpo(a) * 0.35 && verde(c) && c.close > centro(a)) pon("Estrella de la mañana", "UP");
    if (verde(a) && grande(a) && cuerpo(b) < cuerpo(a) * 0.35 && roja(c) && c.close < centro(a)) pon("Estrella del atardecer", "DOWN");
    
    // Tres Soldados / Tres Cuervos
    const firme = x => cuerpo(x) >= rango(x) * 0.6;
    if ([a, b, c].every(x => verde(x) && firme(x)) && b.close > a.close && c.close > b.close) pon("Tres soldados blancos", "UP");
    if ([a, b, c].every(x => roja(x) && firme(x)) && b.close < a.close && c.close < b.close) pon("Tres cuervos negros", "DOWN");
    
    // Marubozu
    if (cuerpo(c) >= rango(c) * 0.9 && grande(c)) pon("Marubozu", verde(c) ? "UP" : "DOWN");
    
    // Pinzas (Tweezers)
    const igual = (x, y) => Math.abs(x - y) <= media * 0.1;
    if (bajaba && roja(b) && verde(c) && igual(b.low, c.low)) pon("Pinzas de suelo", "UP");
    if (subia && verde(b) && roja(c) && igual(b.high, c.high)) pon("Pinzas de techo", "DOWN");
    
    // Golpe de tres líneas (Three Line Strike)
    const [x, y, z, w] = v.slice(-4);
    if ([x, y, z].every(roja) && y.close < x.close && z.close < y.close && verde(w) && w.open <= z.close && w.close > x.open) pon("Tres líneas tras caída", "UP");
    if ([x, y, z].every(verde) && y.close > x.close && z.close > y.close && roja(w) && w.open >= z.close && w.close < x.open) pon("Tres líneas tras subida", "DOWN");
    
    // Mínimos/Máximos iguales
    if (bajaba && roja(b) && roja(c) && igual(b.close, c.close)) pon("Mínimos iguales", "DOWN");
    
    return r;
}

export const PATRONES = [
    "Martillo", "Hombre colgado", "Martillo invertido", "Estrella fugaz",
    "Envolvente alcista", "Envolvente bajista", "Harami alcista", "Harami bajista",
    "Línea penetrante", "Nube oscura", "Estrella de la mañana", "Estrella del atardecer",
    "Tres soldados blancos", "Tres cuervos negros", "Marubozu",
    "Pinzas de suelo", "Pinzas de techo", "Tres líneas tras caída", "Tres líneas tras subida", "Mínimos iguales"
];
