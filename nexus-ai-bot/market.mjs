// web-app/market.mjs

// Filtra mercados activos y válidos (que hayan recibido datos hace menos de 15s)
export function activeMarkets(rows, now = Date.now()) {
    const map = new Map();
    // Encontrar el timestamp más reciente válido para sincronizar
    const newest = Math.max(0, ...rows.filter(m => m.asset < 1e12 && Number.isFinite(m.server_time)).map(m => m.server_time));
    
    for (const m of rows) {
        // Validaciones básicas: ID válido, precio positivo, vela abierta, dato reciente
        if (!(m.asset > 0 && m.asset < 1e12 && 
              Number.isFinite(m.price) && m.price > 0 && 
              m.open_candle && 
              Number.isFinite(m.server_time) && 
              newest - m.server_time < 15000 && 
              Math.abs(now - newest) < 120000)) continue;
        
        // Normalizar nombre (quitar espacios, guiones, mayúsculas)
        const k = m.name.trim().toUpperCase().replace(/[\s/_-]/g, '');
        const old = map.get(k);
        
        // Guardar solo la versión más reciente de cada activo
        if (!old || m.server_time > old.server_time) map.set(k, m);
    }
    return [...map.values()];
}

// Calcula volatilidad comparando las últimas 14 velas con el promedio de las anteriores 60
export function volatility(v) {
    // Necesitamos al menos 75 velas cerradas + 1 actual
    const h = v.slice(-76, -1), o = v.at(-1);
    if (h.length < 75 || !o) return null;
    
    // True Range simplificado
    const tr = h.slice(1).map((c, i) => Math.max(
        c.high - c.low, 
        Math.abs(c.high - h[i].close), 
        Math.abs(c.low - h[i].close)
    ) / h[i].close);
    
    const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
    
    const recent = mean(tr.slice(-14));      // Volatilidad reciente (últimos 14 min)
    const base = mean(tr.slice(-74, -14));   // Volatilidad base (hora anterior)
    
    if (!(base > 0)) return null;
    
    const ratio = recent / base;             // Ratio de cambio de volatilidad
    const shock = (o.high - o.low) / h.at(-1).close / base; // Shock actual
    
    let level = 'Normal';
    if (shock >= 3 || ratio >= 2) level = 'Extrema';
    else if (shock >= 2 || ratio >= 1.5) level = 'Alta';
    else if (ratio < 0.7) level = 'Baja';
    
    return { ratio, shock, atrp: recent * 100, level };
}
